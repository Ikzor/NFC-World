import { describe, expect, test } from "vitest";
import {
  admin, emptyWorld, join, meView, nextPing, recordPush, releasePings, setPresent, subscribePush, takePushes, type Ctx,
} from "../src/game/engine";
import { encrypt, fromBase64, newVapidKeys, sendPush, toBase64, validSub, vapidHeader } from "../src/push";

// Voorbeeld uit RFC 8291, paragraaf 5
const RFC = {
  sub: {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  },
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

describe("versturen", () => {
  test("versleutelt precies zoals het voorbeeld in RFC 8291", async () => {
    const point = fromBase64(RFC.asPublic);
    const jwk = { kty: "EC", crv: "P-256", x: toBase64(point.slice(1, 33)), y: toBase64(point.slice(33)) };
    const curve = { name: "ECDH", namedCurve: "P-256" };
    const pair = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey("jwk", { ...jwk, d: RFC.asPrivate }, curve, false, ["deriveBits"]),
    };
    const body = await encrypt(RFC.sub, "When I grow up, I want to be a watermelon", { salt: fromBase64(RFC.salt), pair });
    expect(toBase64(body)).toBe(RFC.body);
  });

  test("VAPID: geldige handtekening, juiste ontvanger, korter dan een dag geldig", async () => {
    const keys = await newVapidKeys();
    const now = Date.now();
    const header = await vapidHeader(RFC.sub.endpoint, keys, "https://spel.example", now);
    const [, head, claims, signature, k] = header.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
    expect(k).toBe(keys.publicKey);
    const verify = await crypto.subtle.importKey("raw", fromBase64(k!), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verify, fromBase64(signature!),
      new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
    const { aud, exp, sub } = JSON.parse(Buffer.from(claims!, "base64url").toString());
    expect([aud, sub]).toEqual(["https://fcm.googleapis.com", "https://spel.example"]);
    expect(exp - now / 1000).toBeLessThan(24 * 3600);
  });

  test("antwoord van de pushdienst", async () => {
    const answer = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    expect(await sendPush(RFC.sub, "x", "", answer(201))).toBe("ok");
    expect(await sendPush(RFC.sub, "x", "", answer(410))).toBe("gone");
    expect(await sendPush(RFC.sub, "x", "", answer(503))).toBe("failed");
    expect(await sendPush(RFC.sub, "x", "", (async () => { throw new Error("weg"); }) as unknown as typeof fetch)).toBe("failed");
  });

  test("alleen adressen van echte pushdiensten", () => {
    const at = (endpoint: string) => validSub({ ...RFC.sub, endpoint });
    expect(at("https://web.push.apple.com/abc")).toBe(true);
    expect(at("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://evilfcm.googleapis.com.example/x", "https://notpush.apple.com/x", "https://localhost/x", "niets"])
      expect(at(bad)).toBe(false);
    expect(validSub({ ...RFC.sub, auth: "kort" })).toBe(false);
  });
});

describe("berichten", () => {
  const MIN = 60_000;
  function setup() {
    let n = 0;
    const ctx: Ctx = { now: 1_000_000, rand: () => (n = (n * 16807 + 11) % 2147483647) / 2147483647 };
    const w = { ...emptyWorld(), every: 0 };
    admin.createSet(w, ctx);
    admin.newGame(w, ctx);
    const door = w.cards.find((c) => c.kind === "game")!.code;
    const players = ["A", "B", "C"].map((name) => join(w, door, name, ctx));
    players.forEach((p, i) => subscribePush(w, p, { ...RFC.sub, endpoint: `https://push/${i}` }));
    return { w, ctx, players };
  }

  test("meteen: iedereen die er is staat in de wachtrij, en ziet het ook op de pagina", () => {
    const { w, ctx, players } = setup();
    setPresent(w, players[2]!, false, ctx);
    admin.addPing(w, { kind: "text", text: " Hoi ", at: null, repeat: null }, ctx);
    expect(nextPing(w, ctx.now)).toBe(ctx.now);
    expect(meView(w, players[2]!, ctx).messages).toMatchObject([{ text: "Hoi" }]);
    const first = takePushes(w, 1);
    expect(nextPing(w, ctx.now)).toBe(ctx.now);
    const jobs = [...first, ...takePushes(w, 40)];
    expect(jobs.map((j) => j.sub.endpoint)).toEqual(["https://push/0", "https://push/1"]);
    expect(takePushes(w, 40)).toEqual([]);
    recordPush(w, jobs[0]!.pingId, "https://push/0", "ok");
    recordPush(w, jobs[1]!.pingId, "https://push/1", "gone");
    expect(admin.view(w, ctx).game!.pings[0]).toMatchObject({ reached: 1, failed: 1, waiting: 0 });
    expect(admin.view(w, ctx).game!.players.map((p) => p.reachable)).toEqual([true, false, true]);
    expect(w.game!.players.map((p) => meView(w, p, ctx).reachable)).toEqual([true, false, true]);
    expect(nextPing(w, ctx.now)).toBe(null);
  });

  test("op een tijdstip: pas dan zichtbaar, blijft staan bij een nieuw spel, en is te verwijderen", () => {
    const { w, ctx, players } = setup();
    admin.addPing(w, { kind: "text", text: "Later", at: ctx.now + 5 * MIN, repeat: null }, ctx);
    admin.addPing(w, { kind: "text", text: "Eerder", at: ctx.now + 2 * MIN, repeat: null }, ctx);
    expect(nextPing(w, ctx.now)).toBe(ctx.now + 2 * MIN);
    ctx.now += 3 * MIN;
    releasePings(w, ctx);
    expect(meView(w, players[0]!, ctx).messages.map((p) => p.text)).toEqual(["Eerder"]);
    admin.newGame(w, ctx);
    expect(w.game!.pings.map((p) => p.text)).toEqual(["Later"]);
    admin.deletePing(w, w.game!.pings[0]!.id);
    expect(nextPing(w, ctx.now)).toBe(null);
    expect(() => admin.addPing(w, { kind: "text", text: "Te laat", at: ctx.now - 1, repeat: null }, ctx)).toThrow(/toekomst/);
  });

  test("een telefoon hoort bij één speler, een speler heeft hooguit drie telefoons", () => {
    const { w, players } = setup();
    subscribePush(w, players[1]!, { ...RFC.sub, endpoint: "https://push/0" });
    expect(w.game!.push["https://push/0"]!.playerId).toBe(players[1]!.id);
    for (const i of [10, 11, 12]) subscribePush(w, players[1]!, { ...RFC.sub, endpoint: `https://push/${i}` });
    expect(Object.values(w.game!.push).filter((s) => s.playerId === players[1]!.id)).toHaveLength(3);
    expect(w.game!.push["https://push/12"]).toBeDefined();
  });
});
