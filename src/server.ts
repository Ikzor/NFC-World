import { DurableObject } from "cloudflare:workers";
import { timingSafeEqual } from "node:crypto";
import { adminAction, HttpError, playerAction, str, type Body } from "./api";
import { emptyWorld, GameError, nextPing, publicTexts, recordPush, releasePings, takePushes, upgrade, type Ctx, type WorldState } from "./game/engine";
import { newVapidKeys, sendPush, vapidHeader, type VapidKeys } from "./push";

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
      const forAdmin = path.startsWith("/api/admin/");
      // Met de sleutel van beheer mag je als elke speler meedoen
      const as = request.headers.get("x-als");
      if (forAdmin || as) this.checkAdmin(token);
      const result = forAdmin ? adminAction(path.slice(11), body, world, ctx)
        : path === "/api/recover" ? this.limited(ip, () => playerAction("recover", body, { token }, world, ctx))
        : playerAction(path.slice(5), body, as ? { as } : { token }, world, ctx);
      const changed = JSON.stringify(world) !== before;
      if (changed) this.ctx.storage.kv.put("world", world);
      // Pushdiensten willen weten van welke site een melding komt
      if (forAdmin && changed && this.ctx.storage.kv.get("origin") !== origin) this.ctx.storage.kv.put("origin", origin);
      // Bijna alles kan een nieuw tijdstip opleveren: een opdracht met een eindtijd, of een bericht
      if (changed) await this.planPings(world);
      return Response.json(forAdmin ? result : { ...result, pushKey: publicKey, texts: publicTexts(world) }, { headers: { "cache-control": "no-store" } });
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

  private checkAdmin(token: string) {
    const sessions = this.ctx.storage.kv.get<string[]>("adminSessions") ?? [];
    if (!token || !sessions.includes(token)) throw new HttpError(401, "Log opnieuw in.");
  }
  /** Raden wordt na een aantal pogingen geblokkeerd */
  private limited<T>(ip: string, attempt: () => T): T {
    this.checkAttempts(ip);
    try {
      return attempt();
    } catch (e) {
      this.countFailure(ip);
      throw e;
    }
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
}
