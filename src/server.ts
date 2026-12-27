import { DurableObject } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import {
  actAtPlace, admin, answerPass, answerShadow, claimCard, claimWord, confirmWord, crackVault, emptyWorld, GameError, join, meView, openAccount, recover, reportGone, scan,
  setPresent, upgrade, type CardKind, type Ctx, type PlaceMove, type Player, type WorldState,
} from "./game/engine";
import type { AdminView, CardView, PlayerResponse } from "./game/views";

interface Env {
  WORLD: DurableObjectNamespace<World>;
  ASSETS: Fetcher;
  ADMIN_PASSWORD?: string;
}

export default {
  async fetch(request, env): Promise<Response> {
    if (new URL(request.url).pathname.startsWith("/api/"))
      return env.WORLD.get(env.WORLD.idFromName("main")).fetch(request);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Body = Record<string, unknown>;
const str = (b: Body, k: string): string => {
  const v = b[k];
  if (typeof v !== "string" || v.length > 500) throw new HttpError(400, "Ongeldige invoer.");
  return v;
};
const num = (b: Body, k: string): number => {
  const v = b[k];
  if (typeof v !== "number") throw new HttpError(400, "Ongeldige invoer.");
  return v;
};
function placeMove(b: Body): PlaceMove {
  const what = str(b, "what");
  switch (what) {
    case "use": case "wipe": case "collect": return { what };
    case "letter": return { what, sentence: num(b, "sentence"), about: str(b, "about") };
    case "peek": return { what, place: str(b, "place") };
    case "bet": {
      const color = str(b, "color");
      if (color === "rood" || color === "zwart") return { what, color };
    }
  }
  throw new HttpError(400, "Onbekende actie.");
}
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

const ATTEMPT_WINDOW = 10 * 60_000;
const MAX_ATTEMPTS = 20;

/** Eén object houdt kaartjes en spel bij, dus twee scans tegelijk kunnen elkaar niet overschrijven. */
export class World extends DurableObject<Env> {
  /** Foute wachtwoorden en herstelcodes per adres */
  private failures = new Map<string, { count: number; since: number }>();

  override async fetch(request: Request): Promise<Response> {
    try {
      if (request.method !== "POST") throw new HttpError(405, "Alleen POST.");
      const parsed: unknown = await request.json().catch(() => null);
      if (!parsed || typeof parsed !== "object") throw new HttpError(400, "Ongeldige invoer.");
      const body = parsed as Body;
      const path = new URL(request.url).pathname;
      const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
      const ip = request.headers.get("cf-connecting-ip") ?? "local";

      if (path === "/api/admin/login") return Response.json(await this.login(body, ip));
      // Vanaf hier geen await meer: lezen, spelregel en opslaan zijn één stap
      const stored = this.ctx.storage.kv.get<WorldState>("world") ?? emptyWorld();
      const before = JSON.stringify(stored);
      const world = upgrade(stored);
      const ctx: Ctx = { now: Date.now(), rand: secureRandom };
      const result = path.startsWith("/api/admin/")
        ? this.adminAction(path.slice(11), body, token, world, ctx)
        : this.playerAction(path.slice(5), body, token, ip, world, ctx);
      if (JSON.stringify(world) !== before) this.ctx.storage.kv.put("world", world);
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    } catch (e) {
      if (e instanceof GameError) return Response.json({ error: e.message }, { status: 409 });
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Er ging iets mis. Probeer het opnieuw." }, { status: 500 });
    }
  }

  private checkAttempts(ip: string) {
    const f = this.failures.get(ip);
    if (f && Date.now() - f.since > ATTEMPT_WINDOW) this.failures.delete(ip);
    else if (f && f.count >= MAX_ATTEMPTS) throw new HttpError(429, "Te veel pogingen. Wacht tien minuten.");
  }
  private countFailure(ip: string) {
    const f = this.failures.get(ip) ?? { count: 0, since: Date.now() };
    f.count++;
    this.failures.set(ip, f);
  }

  private async login(body: Body, ip: string): Promise<{ token: string }> {
    const expected = this.env.ADMIN_PASSWORD;
    if (!expected) throw new HttpError(503, "Er is nog geen beheerwachtwoord ingesteld (ADMIN_PASSWORD).");
    this.checkAttempts(ip);
    const digest = (s: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    const [a, b] = await Promise.all([digest(str(body, "password")), digest(expected)]);
    if (!timingSafeEqual(new Uint8Array(a), new Uint8Array(b))) {
      this.countFailure(ip);
      throw new HttpError(401, "Dat wachtwoord klopt niet.");
    }
    const token = crypto.randomUUID();
    const sessions = this.ctx.storage.kv.get<string[]>("adminSessions") ?? [];
    this.ctx.storage.kv.put("adminSessions", [token, ...sessions].slice(0, 10));
    return { token };
  }

  private adminAction(action: string, b: Body, token: string, w: WorldState, ctx: Ctx): AdminView {
    const sessions = this.ctx.storage.kv.get<string[]>("adminSessions") ?? [];
    if (!token || !sessions.includes(token)) throw new HttpError(401, "Log opnieuw in.");
    switch (action) {
      case "state": break;
      case "createSet": admin.createSet(w, num(b, "players"), ctx); break;
      case "addCard": {
        const kind = str(b, "kind");
        if (!["game", "pass", "vault", "secret"].includes(kind)) throw new HttpError(400, "Onbekend soort kaartje.");
        admin.addCard(w, kind as CardKind, ctx);
        break;
      }
      case "addPlaces": admin.addPlaces(w, ctx); break;
      case "addPlace": admin.addPlace(w, str(b, "name"), str(b, "action"), ctx); break;
      case "setPlace": admin.setPlace(w, str(b, "code"), str(b, "name"), str(b, "action"), b.enabled === true); break;
      case "deleteCard": admin.deleteCard(w, str(b, "code")); break;
      case "setWritten": admin.setWritten(w, str(b, "code"), b.written === true); break;
      case "setSecret": admin.setSecret(w, str(b, "code"), str(b, "place"), str(b, "content")); break;
      case "newGame": admin.newGame(w, num(b, "roundMinutes"), num(b, "hintMinutes"), ctx); break;
      case "startRound": admin.startRound(w, num(b, "round"), ctx); break;
      case "finish": admin.finish(w); break;
      case "setPresent": admin.setPresent(w, str(b, "id"), b.present === true, ctx); break;
      case "releaseCards": admin.releaseCards(w, str(b, "id"), ctx); break;
      case "addTesters": admin.addTesters(w, Number(b.count ?? 4), ctx); break;
      case "setKnowsPlaces": admin.setKnowsPlaces(w, str(b, "id"), b.value === true); break;
      default: throw new HttpError(404, "Onbekende actie.");
    }
    return admin.view(w, ctx);
  }

  private playerAction(action: string, b: Body, token: string, ip: string, w: WorldState, ctx: Ctx): PlayerResponse {
    const reply = (p: Player | null, card: CardView | null = null, message: string | null = null): PlayerResponse =>
      ({ me: p && meView(w, p, ctx), card, message });

    if (action === "join") {
      const p = join(w, str(b, "code"), str(b, "name"), ctx);
      return { ...reply(p), token: p.token };
    }
    if (action === "recover") {
      this.checkAttempts(ip);
      try {
        const p = recover(w, str(b, "recovery"));
        return { ...reply(p), token: p.token };
      } catch (e) {
        this.countFailure(ip);
        throw e;
      }
    }

    const player = token ? w.game?.players.find((p) => p.token === token) ?? null : null;
    if (action === "me") return reply(player);
    if (!player) {
      if (action !== "scan") throw new HttpError(401, "Meld je eerst aan met de gamekaart.");
      // Alleen de gamekaart mag je zien zonder mee te doen
      const card = w.cards.find((c) => c.code === str(b, "code"));
      if (!card) throw new GameError("Dit kaartje hoort niet bij het spel.");
      if (!w.game) throw new GameError("Er loopt nog geen spel. Vraag de gastheer of gastvrouw om er een te starten.");
      return reply(null, card.kind === "game" ? { kind: "game" } : null);
    }

    switch (action) {
      case "scan": return reply(player, scan(w, player, str(b, "code"), ctx));
      case "claim": {
        const message = claimCard(w, player, str(b, "code"));
        return reply(player, scan(w, player, str(b, "code"), ctx), message);
      }
      case "pass": {
        const message = answerPass(w, player, str(b, "code"), str(b, "codename"), ctx);
        return reply(player, scan(w, player, str(b, "code"), ctx), message);
      }
      case "account": return reply(player, openAccount(w, player, str(b, "code"), str(b, "target"), ctx));
      case "vault": {
        const attempt = b.picklock === true ? "picklock" as const : { answer: str(b, "answer") };
        const message = crackVault(w, player, str(b, "code"), str(b, "target"), attempt, ctx);
        return reply(player, openAccount(w, player, str(b, "code"), str(b, "target"), ctx), message);
      }
      case "place": {
        const { card, message } = actAtPlace(w, player, str(b, "code"), placeMove(b), ctx);
        return reply(player, card, message);
      }
      case "word": return reply(player, null, claimWord(w, player, ctx));
      case "confirm": return reply(player, null, confirmWord(w, player, str(b, "id"), b.yes === true, ctx));
      case "shadow": return reply(player, null, answerShadow(w, player, str(b, "code"), ctx));
      case "gone": return reply(player, null, reportGone(w, player, ctx));
      case "present": setPresent(w, player, b.present === true, ctx); return reply(player);
      default: throw new HttpError(404, "Onbekende actie.");
    }
  }
}
