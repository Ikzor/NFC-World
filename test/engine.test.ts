import { describe, expect, test } from "vitest";
import {
  admin, answerPass, claimCard, crackVault, emptyWorld, join, meView, missionOf, phaseOf, recover, reportGone, scan,
  setPresent, type Ctx, type Player, type WorldState,
} from "../src/game/engine";

const MIN = 60_000;
function seeded(seed: number): Ctx {
  let s = seed;
  return {
    now: 1_000_000,
    rand: () => { // mulberry32
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    },
  };
}

function setup(n = 5, seed = 1) {
  const ctx = seeded(seed);
  const w = emptyWorld();
  admin.createSet(w, n, ctx);
  for (const c of w.cards.filter((c) => c.kind === "secret")) admin.setSecret(w, c.code, `plek ${c.number}`, c.content);
  admin.newGame(w, 30, 10, ctx);
  const gameCard = w.cards.find((c) => c.kind === "game")!.code;
  const players = Array.from({ length: n }, (_, i) => addPlayer(w, gameCard, `Speler ${i + 1}`, ctx));
  return { w, ctx, players, gameCard, game: w.game! };
}
function addPlayer(w: WorldState, gameCard: string, name: string, ctx: Ctx) {
  const p = join(w, gameCard, name, ctx);
  for (const kind of ["pass", "vault"] as const) {
    const free = w.cards.find((c) => c.kind === kind && !w.game!.owners[c.code]);
    if (free) claimCard(w, p, free.code);
  }
  return p;
}
const cardOf = (w: WorldState, p: Player, kind: "pass" | "vault") =>
  w.cards.find((c) => c.kind === kind && w.game!.owners[c.code] === p.id)!.code;

/** Zoekt een verdeling met een jager van beide soorten op hetzelfde contact */
function duel() {
  const s = setup();
  admin.startRound(s.w, 1, s.ctx);
  s.players.forEach((p) => meView(s.w, p, s.ctx));
  const a = s.game.missions.find((m) => m.type === "contact")!;
  const b = s.game.missions.find((m) => m.type === "intercept" && m.contactId === a.contactId)!;
  const get = (id: string) => s.players.find((p) => p.id === id)!;
  return { ...s, hunter: get(a.playerId), rival: get(b.playerId), contact: get(a.contactId!) };
}

test("een set voor 5 spelers is 13 kaartjes en aanvullen laat codes staan", () => {
  const ctx = seeded(1);
  const w = emptyWorld();
  admin.createSet(w, 5, ctx);
  expect(w.cards).toHaveLength(13);
  const codes = w.cards.map((c) => c.code);
  admin.createSet(w, 40, ctx);
  expect(w.cards).toHaveLength(89);
  expect(w.cards.map((c) => c.code)).toEqual(expect.arrayContaining(codes));
});

test("5 spelers: 2 keer contact, 2 keer onderscheppen, 1 keer zoeken, in elke ronde", () => {
  for (let seed = 0; seed < 200; seed++) {
    const { w, ctx, players, game } = setup(5, seed);
    admin.startRound(w, 1, ctx);
    players.forEach((p) => meView(w, p, ctx));
    expect(game.missions.map((m) => m.type).sort()).toEqual(["contact", "contact", "intercept", "intercept", "search"]);
  }
});

test.each([2, 3, 5, 12, 40])("60 willekeurige avonden met %i spelers: elke opdracht heeft een aanwezig contact met pas, nooit jezelf", (n) => {
  const problems: string[] = [];
  for (let seed = 0; seed < 60; seed++) {
    const { w, ctx, players, gameCard, game } = setup(n, seed);
    for (let round = 1; round <= 3; round++) {
      players.forEach((p) => setPresent(w, p, true, ctx));
      admin.startRound(w, round, ctx);
      for (let step = 0; step < n * 3; step++) {
        const p = players[Math.floor(ctx.rand() * players.length)]!;
        const r = ctx.rand();
        if (r < 0.1) setPresent(w, p, !p.present, ctx);
        else if (r < 0.15 && players.length < n + 3) players.push(addPlayer(w, gameCard, `Laat ${players.length}`, ctx));
        else if (r < 0.2) { try { reportGone(w, p, ctx); } catch { /* mag niet altijd */ } }
        else meView(w, p, ctx);
        ctx.now += 10_000;
        const withPass = new Set(w.cards.filter((c) => c.kind === "pass").map((c) => game.owners[c.code]));
        for (const m of game.missions) {
          if (m.round !== round || m.done || !m.contactId) continue;
          const contact = players.find((x) => x.id === m.contactId);
          const good = contact?.present && contact.id !== m.playerId && withPass.has(contact.id)
            && !m.candidates.includes(m.playerId) && (m.type === "intercept" || m.candidates.includes(contact.id));
          if (!good) problems.push(`avond ${seed}, ronde ${round}, stap ${step}`);
        }
      }
      ctx.now = game.roundEndsAt;
    }
    const all = game.players.flatMap((p) => Object.values(p.codenames));
    if (new Set(all).size !== all.length) problems.push(`avond ${seed}: dubbele codenaam`);
  }
  expect(problems).toEqual([]);
});

describe("pas scannen", () => {
  test("eerste krijgt 3, tweede 1, contact 1", () => {
    const { w, ctx, hunter, rival, contact } = duel();
    const pass = cardOf(w, contact, "pass");
    const name = contact.codenames[1]!;
    expect(answerPass(w, rival, pass, "Foutnaam", ctx)).toMatch(/klopt niet/);
    answerPass(w, rival, pass, ` ${name.toUpperCase()} `, ctx);
    expect(meView(w, hunter, ctx).mission!.rivalWasFirst).toBe(true);
    answerPass(w, hunter, pass, name, ctx);
    answerPass(w, hunter, pass, name, ctx);
    expect([rival.score, hunter.score, contact.score]).toEqual([3, 1, 1]);
  });
  test("na drie fouten even dicht", () => {
    const { w, ctx, rival, contact } = duel();
    const pass = cardOf(w, contact, "pass");
    for (let i = 0; i < 3; i++) answerPass(w, rival, pass, "fout", ctx);
    expect(() => answerPass(w, rival, pass, contact.codenames[1]!, ctx)).toThrow(/Te vaak/);
    ctx.now += 6 * MIN;
    expect(answerPass(w, rival, pass, contact.codenames[1]!, ctx)).toMatch(/eerste/);
  });
  test("zonder opdracht geen punten, buiten een ronde niets", () => {
    const { w, ctx, players, game, contact } = duel();
    const other = players.find((p) => p !== contact && missionOf(game, p.id)!.contactId !== contact.id)!;
    expect(answerPass(w, other, cardOf(w, contact, "pass"), contact.codenames[1]!, ctx)).toMatch(/geen opdracht/);
    expect(other.score).toBe(0);
    ctx.now = game.roundEndsAt;
    expect(() => answerPass(w, other, cardOf(w, contact, "pass"), "x", ctx)).toThrow(/geen ronde/);
  });
});

describe("kluis", () => {
  test("goed antwoord toont de codenaam, eigenaar weet niet wie", () => {
    const { w, ctx, rival, contact } = duel();
    const code = cardOf(w, contact, "vault");
    const view = scan(w, rival, code, ctx);
    if (view.kind !== "vault") throw new Error();
    expect(scan(w, rival, code, ctx)).toEqual(view); // zelfde antwoorden bij herladen
    expect(new Set(view.options).size).toBe(4);
    const right = view.options.find((o) => Object.values(contact.cover).includes(o))!;
    crackVault(w, rival, code, { answer: right }, ctx);
    expect(scan(w, rival, code, ctx)).toMatchObject({ codename: contact.codenames[1] });
    expect(contact.log[0]!.text).not.toContain(rival.name);
  });
  test("fout antwoord sluit 15 minuten en verraadt de dader; loper werkt dan nog", () => {
    const { w, ctx, rival, contact } = duel();
    const code = cardOf(w, contact, "vault");
    const view = scan(w, rival, code, ctx);
    if (view.kind !== "vault") throw new Error();
    const wrong = view.options.find((o) => !Object.values(contact.cover).includes(o))!;
    crackVault(w, rival, code, { answer: wrong }, ctx);
    expect(contact.score).toBe(1);
    expect(contact.log[0]!.text).toContain(rival.name);
    expect(() => crackVault(w, rival, code, { answer: wrong }, ctx)).toThrow(/dicht/);
    expect(() => crackVault(w, rival, code, "picklock", ctx)).toThrow(/geen loper/);
    rival.picklocks = 1;
    expect(crackVault(w, rival, code, "picklock", ctx)).toBe("Gekraakt!");
    expect(rival.picklocks).toBe(0);
  });
});

test("geheime kaart: zoekopdracht 2 punten, inhoud één keer", () => {
  const { w, ctx, players, game } = duel();
  const m = game.missions.find((x) => x.type === "search")!;
  const p = players.find((x) => x.id === m.playerId)!;
  expect(scan(w, p, m.secretCode!, ctx)).toMatchObject({ first: true });
  expect(p.score).toBe(2);
  const kit = [p.picklocks, p.notes.length];
  expect(scan(w, p, m.secretCode!, ctx)).toMatchObject({ first: false });
  expect([p.score, p.picklocks, p.notes.length]).toEqual([2, ...kit]);
});

test("extra hint na 10 minuten", () => {
  const { w, ctx, hunter, rival, contact } = duel();
  expect(meView(w, hunter, ctx).mission!.facts).toHaveLength(1);
  expect(meView(w, rival, ctx).mission!.hints).toHaveLength(0);
  ctx.now += 10 * MIN;
  expect(meView(w, hunter, ctx).mission!.facts).toHaveLength(2);
  expect(meView(w, rival, ctx).mission!.hints).toHaveLength(1);
  expect(JSON.stringify(meView(w, rival, ctx))).not.toContain(contact.codenames[1]);
});

test("vertrekt het contact, dan krijgen beide jagers samen een nieuw contact", () => {
  const { w, ctx, game, hunter, rival, contact } = duel();
  setPresent(w, contact, false, ctx);
  const [a, b] = [missionOf(game, hunter.id)!, missionOf(game, rival.id)!];
  expect(a.contactId).not.toBe(contact.id);
  expect(a.contactId).toBe(b.contactId);
});

test("rondes: niet overslaan bij dubbel tikken, einde na ronde 3 toont identiteiten", () => {
  const { w, ctx, game, players } = setup();
  admin.startRound(w, 1, ctx);
  expect(() => admin.startRound(w, 1, ctx)).toThrow(/al gestart/);
  expect(phaseOf(game, game.roundEndsAt)).toBe("break");
  admin.startRound(w, 2, ctx);
  admin.startRound(w, 3, ctx);
  expect(meView(w, players[0]!, ctx).results).toBeNull();
  ctx.now = game.roundEndsAt;
  expect(meView(w, players[0]!, ctx).results![0]!.codenames).toHaveLength(3);
});

test("aanmelden: naam uniek, alleen via gamekaart, herstelcode werkt", () => {
  const { w, ctx, players, gameCard } = setup();
  expect(() => join(w, gameCard, "speler 1", ctx)).toThrow(/bezet/);
  expect(() => join(w, cardOf(w, players[0]!, "pass"), "Nieuw", ctx)).toThrow(/gamekaart/);
  expect(recover(w, players[2]!.recovery.toLowerCase())).toBe(players[2]);
});

test("beheer ziet geen codenamen, zodat de beheerder kan meespelen", () => {
  const { w, ctx, contact } = duel();
  expect(JSON.stringify(admin.view(w, ctx))).not.toContain(contact.codenames[1]);
});
