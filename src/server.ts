import { DurableObject } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import {
  actAtPlace, admin, answerPass, answerShadow, claimCard, claimWord, confirmWord, crackLocker, dropMission, emptyWorld, GameError, join, leave, meView, nextPing, openLocker, publicTexts, recordPush, recover, releasePings, reportGone, resumeMission, scan,
  setPresent, subscribePush, takePushes, toastWith, upgrade, type CardKind, type Ctx, type PlaceMove, type Player, type WorldState, writeInBook,
} from "./game/engine";
import { dropTask, reportSeen } from "./game/events";
import { newVapidKeys, sendPush, validSub, vapidHeader, type VapidKeys } from "./push";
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
    case "letter": return { what, sentence: str(b, "sentence"), about: str(b, "about") };
    case "peek": return { what, place: str(b, "place") };
    case "bet": {
      const color = str(b, "color");
      if (color === "rood" || color === "zwart") return { what, color };
    }
  }
  throw new HttpError(400, "Onbekende actie.");
}
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
const rules = (): Ctx => ({ now: Date.now(), rand: secureRandom });

const ATTEMPT_WINDOW = 10 * 60_000;
const MAX_ATTEMPTS = 20;
/** Het gratis plan staat 50 verzoeken per keer toe, en 6 tegelijk */
const PUSH_BATCH = 40;
const PUSH_PARALLEL = 6;

/** Eén object houdt kaartjes en spel bij, dus twee scans tegelijk kunnen elkaar niet overschrijven. */
export class World extends DurableObject<Env> {
  /** Foute wachtwoorden en herstelcodes per adres */
  private failures = new Map<string, { count: number; since: number }>();

  private vapid?: Promise<VapidKeys>;
  private vapidHeaders = new Map<string, { header: string; at: number }>();

  /** De sleutels voor meldingen maakt de site zelf aan, één keer */
  private vapidKeys(): Promise<VapidKeys> {
    return this.vapid ??= (async () => {
      const stored = this.ctx.storage.kv.get<VapidKeys>("vapid");
      if (stored) return stored;
      const fresh = await newVapidKeys();
      this.ctx.storage.kv.put("vapid", fresh);
      return fresh;
    })();
  }

  private load = () => upgrade(this.ctx.storage.kv.get<WorldState>("world") ?? emptyWorld(), rules());

  private async planPings(world: WorldState) {
    const next = nextPing(world, Date.now());
    if (next === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(next);
  }

  /** Verstuurt meldingen: meteen na de knop, of op het tijdstip dat klaarstaat. */
  override async alarm() {
    const world = this.load();
    releasePings(world, rules());
    const batch = takePushes(world, PUSH_BATCH);
    this.ctx.storage.kv.put("world", world);

    const lane = async () => {
      for (let job = batch.shift(); job; job = batch.shift()) {
        const { pingId, text, from, sub } = job;
        const result = await sendPush(sub, JSON.stringify({ id: pingId, title: `Bericht van ${from}`, text }), await this.authorization(sub.endpoint));
        // Tijdens het versturen speelt iedereen door, dus steeds opnieuw laden
        const latest = this.load();
        recordPush(latest, pingId, sub.endpoint, result);
        this.ctx.storage.kv.put("world", latest);
      }
    };
    await Promise.all(Array.from({ length: PUSH_PARALLEL }, lane));
    await this.planPings(this.load());
  }

  private async authorization(endpoint: string): Promise<string> {
    const { origin } = new URL(endpoint);
    const known = this.vapidHeaders.get(origin);
    if (known && Date.now() - known.at < 6 * 60 * 60_000) return known.header;
    const site = this.ctx.storage.kv.get<string>("origin") ?? "https://workers.dev";
    const header = await vapidHeader(endpoint, await this.vapidKeys(), site, Date.now());
    this.vapidHeaders.set(origin, { header, at: Date.now() });
    return header;
  }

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
      const { publicKey } = await this.vapidKeys();
      const { origin } = new URL(request.url);
      // Vanaf hier geen await meer: lezen, spelregel en opslaan zijn één stap
      const stored = this.ctx.storage.kv.get<WorldState>("world") ?? emptyWorld();
      const before = JSON.stringify(stored);
      const ctx = rules();
      const world = upgrade(stored, ctx);
      // Een late wekker mag niemand extra tijd geven
      releasePings(world, ctx);
      const result = path.startsWith("/api/admin/")
        ? this.adminAction(path.slice(11), body, token, world, ctx)
        : this.playerAction(path.slice(5), body, token, ip, world, ctx);
      const changed = JSON.stringify(world) !== before;
      if (changed) this.ctx.storage.kv.put("world", world);
      const planned = ["addPing", "deletePing", "newGame", "setTalk", "startEvent", "stopRun"].some((a) => path === `/api/admin/${a}`);
      // Pushdiensten willen weten van welke site een melding komt
      if (planned) this.ctx.storage.kv.put("origin", origin);
      // Een scan kan de volgende stap van een event openen
      if (planned || (changed && nextPing(world, ctx.now) !== null)) await this.planPings(world);
      return Response.json(path.startsWith("/api/admin/") ? result : { ...result, pushKey: publicKey, texts: publicTexts(world) }, { headers: { "cache-control": "no-store" } });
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
      case "createSet": admin.createSet(w, ctx); break;
      case "addCards": {
        const kind = str(b, "kind");
        if (!["pass", "secret"].includes(kind)) throw new HttpError(400, "Onbekend soort kaartje.");
        admin.addCards(w, kind as CardKind, num(b, "count"), ctx);
        break;
      }
      case "addPlaces": admin.addPlaces(w, ctx); break;
      case "addPlace": admin.addPlace(w, str(b, "name"), str(b, "action"), ctx); break;
      case "setPlace": admin.setPlace(w, str(b, "code"), str(b, "name"), str(b, "action"), b.enabled === true, str(b, "story")); break;
      case "deleteCard": admin.deleteCard(w, str(b, "code")); break;
      case "setWritten": admin.setWritten(w, str(b, "code"), b.written === true); break;
      case "setSecret": admin.setSecret(w, str(b, "code"), str(b, "place"), str(b, "content"), str(b, "story")); break;
      case "setTexts": {
        if (!b.texts || typeof b.texts !== "object") throw new HttpError(400, "Ongeldige invoer.");
        admin.setTexts(w, b.texts as Record<string, unknown>);
        break;
      }
      case "newGame": admin.newGame(w, num(b, "hintMinutes"), ctx); break;
      case "addPing": {
        const kind = str(b, "kind");
        if (kind !== "text" && kind !== "mission" && kind !== "hint") throw new HttpError(400, "Onbekend soort bericht.");
        const repeat = b.minutes === null ? null : { minutes: num(b, "minutes"), left: num(b, "times") };
        admin.addPing(w, { kind, text: str(b, "text"), at: b.at === null ? null : num(b, "at"), repeat }, ctx);
        break;
      }
      case "saveEvent": admin.saveEvent(w, b.id === null ? null : str(b, "id"), b.name, b.steps, ctx); break;
      case "deleteEvent": admin.deleteEvent(w, str(b, "id")); break;
      case "addEventExamples": admin.addEventExamples(w, ctx); break;
      case "startEvent": admin.startEvent(w, str(b, "id"), ctx); break;
      case "stopRun": admin.stopRun(w, str(b, "id")); break;
      case "deletePing": admin.deletePing(w, str(b, "id")); break;
      case "setTalk": admin.setTalk(w, b.talk === true); break;
      case "setPresent": admin.setPresent(w, str(b, "id"), b.present === true, ctx); break;
      case "releaseCards": admin.releaseCards(w, str(b, "id"), ctx); break;
      case "addTesters": admin.addTesters(w, Number(b.count ?? 4), ctx); break;
      case "setKnowsPlaces": admin.setKnowsPlaces(w, str(b, "id"), b.value === true); break;
      default: throw new HttpError(404, "Onbekende actie.");
    }
    return admin.view(w, ctx);
  }

  private playerAction(action: string, b: Body, token: string, ip: string, w: WorldState, ctx: Ctx): Omit<PlayerResponse, "pushKey" | "texts"> {
    const reply = (p: Player | null, card: CardView | null = null, message: string | null = null): Omit<PlayerResponse, "pushKey" | "texts"> =>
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
      case "locker": return reply(player, openLocker(w, player, str(b, "code"), str(b, "target"), ctx));
      case "crack": {
        const attempt = b.picklock === true ? "picklock" as const : { answer: str(b, "answer") };
        const message = crackLocker(w, player, str(b, "code"), str(b, "target"), attempt, ctx);
        return reply(player, openLocker(w, player, str(b, "code"), str(b, "target"), ctx), message);
      }
      case "place": {
        const { card, message } = actAtPlace(w, player, str(b, "code"), placeMove(b), ctx);
        return reply(player, card, message);
      }
      case "book": {
        const { card, message } = writeInBook(w, player, str(b, "code"), str(b, "text"), ctx);
        return reply(player, card, message);
      }
      case "toast": {
        const { card, message } = toastWith(w, player, str(b, "code"), ctx);
        return reply(player, card, message);
      }
      case "push": {
        const sub = { endpoint: str(b, "endpoint"), p256dh: str(b, "p256dh"), auth: str(b, "auth") };
        if (!validSub(sub)) throw new GameError("Meldingen werken niet in deze browser. Berichten komen wel op deze pagina.");
        subscribePush(w, player, sub);
        return reply(player);
      }
      case "word": return reply(player, null, claimWord(w, player, str(b, "id")));
      case "confirm": return reply(player, null, confirmWord(w, player, str(b, "id"), b.yes === true, ctx));
      case "shadow": return reply(player, null, answerShadow(w, player, str(b, "id"), str(b, "code"), ctx));
      case "seen": return reply(player, null, reportSeen(w, player, str(b, "id"), b.who === null ? null : str(b, "who"), ctx));
      case "leave": {
        const message = leave(w, player, str(b, "code"), ctx);
        return reply(player, scan(w, player, str(b, "code"), ctx), message);
      }
      case "drop": return reply(player, null, dropMission(w, player, str(b, "id")));
      case "resume": return reply(player, null, resumeMission(w, player, str(b, "id"), ctx));
      case "dropTask": return reply(player, null, dropTask(w, player, str(b, "id"), ctx));
      case "gone": return reply(player, null, reportGone(w, player, str(b, "id"), ctx));
      case "present": setPresent(w, player, b.present === true, ctx); return reply(player);
      default: throw new HttpError(404, "Onbekende actie.");
    }
  }
}
