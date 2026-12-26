import { describe, expect, test } from "vitest";
import {
  admin, answerPass, claimCard, crackVault, emptyWorld, join, meView, missionOf, openAccount, phaseOf, recover, reportGone, scan,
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
  const free = w.cards.find((c) => c.kind === "pass" && !w.game!.owners[c.code]);
  if (free) claimCard(w, p, free.code);
  return p;
}
const passOf = (w: WorldState, p: Player) =>
  w.cards.find((c) => c.kind === "pass" && w.game!.owners[c.code] === p.id)!.code;
const vaultCode = (w: WorldState) => w.cards.find((c) => c.kind === "vault")!.code;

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

test("een set voor 5 spelers is 9 kaartjes en aanvullen laat codes staan", () => {
  const ctx = seeded(1);
  const w = emptyWorld();
  admin.createSet(w, 5, ctx);
  expect(w.cards).toHaveLength(9);
  const codes = w.cards.map((c) => c.code);
  admin.createSet(w, 40, ctx);
  expect(w.cards).toHaveLength(51);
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
    const pass = passOf(w, contact);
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
    const pass = passOf(w, contact);
    for (let i = 0; i < 3; i++) answerPass(w, rival, pass, "fout", ctx);
    expect(() => answerPass(w, rival, pass, contact.codenames[1]!, ctx)).toThrow(/Te vaak/);
    ctx.now += 6 * MIN;
    expect(answerPass(w, rival, pass, contact.codenames[1]!, ctx)).toMatch(/eerste/);
  });
  test("zonder opdracht geen punten, buiten een ronde niets", () => {
    const { w, ctx, players, game, contact } = duel();
    const other = players.find((p) => p !== contact && missionOf(game, p.id)!.contactId !== contact.id)!;
    expect(answerPass(w, other, passOf(w, contact), contact.codenames[1]!, ctx)).toMatch(/geen opdracht/);
    expect(other.score).toBe(0);
    ctx.now = game.roundEndsAt;
    expect(() => answerPass(w, other, passOf(w, contact), "x", ctx)).toThrow(/geen ronde/);
  });
});

describe("kluis", () => {
  test("goed antwoord toont de codenaam, eigenaar weet niet wie", () => {
    const { w, ctx, rival, contact } = duel();
    const code = vaultCode(w);
    const view = openAccount(w, rival, code, contact.id, ctx);
    if (view.kind !== "account") throw new Error();
    expect(openAccount(w, rival, code, contact.id, ctx)).toEqual(view); // zelfde antwoorden bij herladen
    expect(new Set(view.options).size).toBe(4);
    const right = view.options.find((o) => Object.values(contact.cover).includes(o))!;
    crackVault(w, rival, code, contact.id, { answer: right }, ctx);
    expect(openAccount(w, rival, code, contact.id, ctx)).toMatchObject({ codename: contact.codenames[1] });
    expect(contact.log[0]!.text).not.toContain(rival.name);
  });
  test("fout antwoord sluit 15 minuten en verraadt de dader; loper werkt dan nog", () => {
    const { w, ctx, rival, contact } = duel();
    const code = vaultCode(w);
    const view = openAccount(w, rival, code, contact.id, ctx);
    if (view.kind !== "account") throw new Error();
    const wrong = view.options.find((o) => !Object.values(contact.cover).includes(o))!;
    crackVault(w, rival, code, contact.id, { answer: wrong }, ctx);
    expect(contact.score).toBe(1);
    expect(contact.log[0]!.text).toContain(rival.name);
    expect(() => crackVault(w, rival, code, contact.id, { answer: wrong }, ctx)).toThrow(/dicht/);
    expect(() => crackVault(w, rival, code, contact.id, "picklock", ctx)).toThrow(/geen loper/);
    rival.picklocks = 1;
    expect(crackVault(w, rival, code, contact.id, "picklock", ctx)).toBe("Gekraakt!");
    expect(rival.picklocks).toBe(0);
  });
});

test("algemene kluis: iedereen kiest een account, ook met oude persoonlijke kluiskaarten", () => {
  const { w, ctx, players, game, contact } = duel();
  admin.addCard(w, "vault", ctx);
  const old = w.cards.at(-1)!.code;
  game.owners[old] = players[0]!.id; // zo bewaarde de vorige versie een eigenaar
  for (const code of [vaultCode(w), old]) {
    const view = scan(w, players[0]!, code, ctx);
    if (view.kind !== "vault") throw new Error();
    expect(view.accounts.map((a) => a.name)).toEqual(players.slice(1).map((p) => p.name));
    expect(JSON.stringify(view)).not.toContain(contact.codenames[1]);
  }
  expect(() => openAccount(w, players[0]!, old, players[0]!.id, ctx)).toThrow(/eigen account/);
  admin.deleteCard(w, old);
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
  expect(() => join(w, passOf(w, players[0]!), "Nieuw", ctx)).toThrow(/gamekaart/);
  expect(recover(w, players[2]!.recovery.toLowerCase())).toBe(players[2]);
});

test("beheer ziet geen codenamen, zodat de beheerder kan meespelen", () => {
  const { w, ctx, contact } = duel();
  expect(JSON.stringify(admin.view(w, ctx))).not.toContain(contact.codenames[1]);
});

test("testspelers: vier met pas, herhalen voegt niets toe, sleutels alleen van testspelers", () => {
  const ctx = seeded(1);
  const w = emptyWorld();
  admin.createSet(w, 5, ctx);
  admin.newGame(w, 30, 10, ctx);
  admin.addTesters(w, ctx);
  admin.addTesters(w, ctx);
  const me = addPlayer(w, w.cards.find((c) => c.kind === "game")!.code, "Ruben", ctx);
  admin.startRound(w, 1, ctx);
  expect(w.game!.players.map((p) => meView(w, p, ctx).hasPass)).toEqual(Array(5).fill(true));
  const view = admin.view(w, ctx);
  expect(view.testers).toHaveLength(4);
  expect(JSON.stringify(view)).not.toContain(me.token);
});
