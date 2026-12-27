import { describe, expect, test } from "vitest";
import {
  actAtPlace, admin, answerShadow, claimWord, confirmWord, upgrade, answerPass, claimCard, crackVault, emptyWorld, join, meView, missionOf, openAccount, phaseOf, recover, reportGone, scan,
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

function setup(n = 5, seed = 1, places = false) {
  const ctx = seeded(seed);
  const w = emptyWorld();
  admin.createSet(w, n, ctx);
  for (const c of w.cards.filter((c) => c.kind === "secret")) admin.setSecret(w, c.code, `plek ${c.number}`, c.content);
  if (places) admin.addPlaces(w, ctx);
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

test.each([2, 3, 4, 5, 12, 40])("60 willekeurige avonden met %i spelers: elke opdracht heeft een aanwezig contact met pas, nooit jezelf", (n) => {
  const problems: string[] = [];
  for (let seed = 0; seed < 60; seed++) {
    const { w, ctx, players, gameCard, game } = setup(n, seed, seed % 2 === 1);
    for (let round = 1; round <= 3; round++) {
      players.forEach((p) => setPresent(w, p, true, ctx));
      admin.startRound(w, round, ctx);
      for (let step = 0; step < n * 3; step++) {
        const p = players[Math.floor(ctx.rand() * players.length)]!;
        const r = ctx.rand();
        if (r < 0.1) setPresent(w, p, !p.present, ctx);
        else if (r < 0.15 && players.length < n + 3) players.push(addPlayer(w, gameCard, `Laat ${players.length}`, ctx));
        else if (r < 0.2) { try { reportGone(w, p, ctx); } catch { /* mag niet altijd */ } }
        else if (r < 0.5 && seed % 2 === 1) scan(w, p, w.cards.filter((c) => c.kind === "place")[Math.floor(ctx.rand() * 8)]!.code, ctx);
        else meView(w, p, ctx);
        ctx.now += 10_000;
        const withPass = new Set(w.cards.filter((c) => c.kind === "pass").map((c) => game.owners[c.code]));
        for (const m of game.missions) {
          if (m.round !== round || m.done) continue;
          if (m.targetId && !players.find((x) => x.id === m.targetId)?.present) problems.push(`avond ${seed}: doelwit is weg`);
          if (!m.contactId) continue;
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

describe("kleine groepen", () => {
  test.each([[2, 6], [3, 7], [4, 8]])("%i spelers: %i kaartjes, iedereen heeft elke ronde een haalbare opdracht", (n, cards) => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const places = seed % 2 === 1;
      const { w, ctx, players, game } = setup(n, seed, places);
      if (w.cards.length !== cards + (places ? 8 : 0)) problems.push(`${w.cards.length} kaartjes`);
      if (seed % 4 < 2) for (const c of w.cards) c.place = ""; // zonder raadsels
      for (const round of [1, 2, 3]) {
        admin.startRound(w, round, ctx);
        for (const p of players) {
          if (places) scan(w, p, w.cards.find((c) => c.kind === "place")!.code, ctx);
          const m = meView(w, p, ctx).mission;
          if (!m) { problems.push(`avond ${seed}, ronde ${round}: geen opdracht`); continue; }
          seen.add(m.type);
          if (m.type === "contact" && m.candidates!.length < 2) problems.push(`avond ${seed}: niets te raden`);
          if (m.type === "toast" && n < 4) problems.push(`avond ${seed}: te weinig gasten om te proosten`);
        }
        ctx.now = game.roundEndsAt;
      }
    }
    expect(problems).toEqual([]);
    const types = ["contact", "intercept", "regular", "search", "shadow", "toast", "word"];
    expect([...seen].sort()).toEqual(types.filter((t) => !(t === "contact" && n < 3) && !(t === "toast" && n < 4)));
  });

  test("2 spelers: de kluis geeft de codenaam, daarna de pas", () => {
    const { w, ctx, players } = setup(2);
    const [a, b] = players as [Player, Player];
    admin.startRound(w, 1, ctx);
    expect(meView(w, a, ctx).mission!.type).toBe("intercept");
    const v = openAccount(w, a, vaultCode(w), b.id, ctx);
    if (v.kind !== "account") throw new Error();
    crackVault(w, a, vaultCode(w), b.id, { answer: v.options.find((o) => Object.values(b.cover).includes(o))! }, ctx);
    answerPass(w, a, passOf(w, b), meView(w, a, ctx).known[0]!.codename, ctx);
    expect([a.score, b.score]).toEqual([3, 1]);
  });

  test("2 spelers: de ander duwt je uit de bezoekerslijst", () => {
    const { w, ctx, players, game } = setup(2, 1, true);
    const [a, b] = players as [Player, Player];
    admin.startRound(w, 1, ctx);
    const [x, y, z] = w.cards.filter((c) => c.kind === "place").map((c) => c.code) as [string, string, string];
    game.missions.push({ round: 1, playerId: a.id, type: "regular", contactId: null, candidates: [], secretCode: null,
      assignedAt: ctx.now, bonusHints: 0, reportedGone: false, done: false, points: 0, places: [x, y, z] });
    const go = (p: Player, code: string) => { ctx.now += 1000; scan(w, p, code, ctx); };
    go(a, x); go(b, x); go(a, y); go(a, z);
    expect(a.score).toBe(0);
    go(a, x);
    expect(a.score).toBe(2);
  });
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
  admin.addTesters(w, 4, ctx);
  admin.addTesters(w, 4, ctx);
  const me = addPlayer(w, w.cards.find((c) => c.kind === "game")!.code, "Ruben", ctx);
  admin.startRound(w, 1, ctx);
  expect(w.game!.players.map((p) => meView(w, p, ctx).hasPass)).toEqual(Array(5).fill(true));
  const view = admin.view(w, ctx);
  expect(view.testers).toHaveLength(4);
  expect(JSON.stringify(view)).not.toContain(me.token);
});

describe("locaties", () => {
  const start = (n = 5) => {
    const s = setup(n, 1, true);
    admin.startRound(s.w, 1, s.ctx);
    const at = (action: string) => s.w.cards.find((c) => c.action === action)!.code;
    const go = (p: Player, action: string) => {
      const v = scan(s.w, p, at(action), s.ctx);
      if (v.kind !== "place") throw new Error();
      return v;
    };
    const code = (p: Player) => p.codenames[1]!;
    return { ...s, at, go, code };
  };
  const give = (s: ReturnType<typeof start>, p: Player, mission: object) => {
    s.game.missions = s.game.missions.filter((m) => m.playerId !== p.id);
    s.game.missions.push({
      round: 1, playerId: p.id, type: "regular", contactId: null, candidates: [], secretCode: null,
      assignedAt: s.ctx.now, bonusHints: 0, reportedGone: false, done: false, points: 0, ...mission,
    });
  };

  test("je ziet de laatste drie anderen en komt er zelf bij", () => {
    const s = start();
    for (const p of s.players) { s.ctx.now += 1000; s.go(p, "balcony"); }
    expect(s.go(s.players[0]!, "balcony").visitors.map((v) => v.name)).toEqual([4, 3, 2].map((i) => s.code(s.players[i]!)));
  });

  test("spoor wissen kost een fiche en blijft weg bij opnieuw openen", () => {
    const s = start();
    const [a, b] = s.players as [Player, Player];
    s.go(a, "bar");
    actAtPlace(s.w, a, s.at("bar"), { what: "wipe" }, s.ctx);
    s.go(a, "bar");
    expect(a.chips).toBe(1);
    expect(s.go(b, "bar").visitors).toEqual([]);
    s.ctx.now += 11 * MIN;
    s.go(a, "bar");
    expect(s.go(b, "bar").visitors).toHaveLength(1);
  });

  test("vermomming laat bij het volgende bezoek een valse codenaam achter", () => {
    const s = start();
    const [a, b] = s.players as [Player, Player];
    s.go(a, "stock");
    actAtPlace(s.w, a, s.at("stock"), { what: "use" }, s.ctx);
    expect(() => actAtPlace(s.w, a, s.at("stock"), { what: "use" }, s.ctx)).toThrow(/deze ronde/);
    s.go(a, "stock");
    expect(a.disguises).toBe(1);
    s.go(a, "coats");
    const seen = s.go(b, "coats").visitors[0]!.name;
    expect(s.players.map(s.code)).not.toContain(seen);
    expect(a.disguises).toBe(0);
  });

  test("roulette: één beurt per kwartier, inzet verdubbelt of verdwijnt", () => {
    const s = start();
    const p = s.players[0]!;
    s.go(p, "roulette");
    const totals = new Set<number>();
    for (let i = 0; i < 30; i++) {
      p.chips = 2;
      actAtPlace(s.w, p, s.at("roulette"), { what: "bet", color: "rood" }, s.ctx);
      expect(() => actAtPlace(s.w, p, s.at("roulette"), { what: "collect" }, s.ctx)).toThrow(/later/);
      totals.add(p.chips);
      p.chipAt = 0;
    }
    expect([...totals].sort()).toEqual([1, 3]);
    p.chips = 0;
    expect(() => actAtPlace(s.w, p, s.at("roulette"), { what: "bet", color: "rood" }, s.ctx)).toThrow(/geen fiche/);
  });

  test("tuin: samen binnen 2 minuten, één keer per ronde per paar", () => {
    const s = start();
    const [a, b, c] = s.players as [Player, Player, Player];
    s.go(a, "meeting");
    s.go(b, "meeting");
    s.go(a, "meeting");
    expect([a.chips, b.chips]).toEqual([3, 3]);
    s.ctx.now += 3 * MIN;
    s.go(c, "meeting");
    expect(c.chips).toBe(2);
  });

  test("bar, keuken, wc: kosten en grenzen", () => {
    const s = start();
    const p = s.players[0]!;
    s.go(p, "bar");
    expect(() => actAtPlace(s.w, p, s.at("lab"), { what: "use" }, s.ctx)).toThrow(/Scan de locatie/);
    s.go(p, "lab");
    actAtPlace(s.w, p, s.at("lab"), { what: "use" }, s.ctx);
    expect([p.picklocks, p.chips]).toEqual([1, 0]);
    expect(() => actAtPlace(s.w, p, s.at("bar"), { what: "use" }, s.ctx)).toThrow(/geen fiche/);
    p.chips = 1;
    s.go(s.players[1]!, "coats");
    expect(actAtPlace(s.w, p, s.at("bar"), { what: "peek", place: s.at("coats") }, s.ctx).message).toContain(s.code(s.players[1]!));
    s.go(p, "mailbox");
    actAtPlace(s.w, p, s.at("mailbox"), { what: "letter", sentence: 0, about: s.players[1]!.id }, s.ctx);
    expect(s.go(s.players[2]!, "mailbox").letter).toBe("Vertrouw Speler 2 niet.");
    expect(() => actAtPlace(s.w, p, s.at("mailbox"), { what: "letter", sentence: 0, about: p.id }, s.ctx)).toThrow(/deze ronde/);
  });

  test("stamgast: drie lijsten tegelijk, waaronder de kluis", () => {
    const s = start();
    const p = s.players[0]!;
    give(s, p, { type: "regular", places: [s.at("bar"), s.at("lab"), "vault"] });
    s.go(p, "bar");
    s.go(p, "lab");
    expect(p.score).toBe(0);
    scan(s.w, p, vaultCode(s.w), s.ctx);
    expect(p.score).toBe(2);
  });

  test("schaduw: alleen de laatste herkenbare plek is goed", () => {
    const s = start();
    const [p, target] = s.players as [Player, Player];
    s.go(target, "bar");
    s.ctx.now += 1000;
    s.go(target, "lab");
    give(s, p, { type: "shadow", targetId: target.id });
    expect(answerShadow(s.w, p, s.at("bar"), s.ctx)).toMatch(/Nee/);
    expect(() => answerShadow(s.w, p, s.at("lab"), s.ctx)).toThrow(/Wacht/);
    s.ctx.now += 6 * MIN;
    answerShadow(s.w, p, s.at("lab"), s.ctx);
    expect(p.score).toBe(2);
  });

  test("wachtwoord: pas punten na bevestiging door het doelwit", () => {
    const s = start();
    const [p, target, other] = s.players as [Player, Player, Player];
    give(s, p, { type: "word", targetId: target.id, word: "augurk" });
    claimWord(s.w, p, s.ctx);
    expect(p.score).toBe(0);
    expect(meView(s.w, target, s.ctx).confirm).toEqual([{ id: p.id, name: p.name, word: "augurk" }]);
    expect(() => confirmWord(s.w, other, p.id, true, s.ctx)).toThrow();
    confirmWord(s.w, target, p.id, true, s.ctx);
    expect(p.score).toBe(2);
  });

  test("proost: drie passen binnen twee minuten", () => {
    const s = start();
    const [p, ...rest] = s.players as [Player, ...Player[]];
    give(s, p, { type: "toast", word: "ridder Rookworst", toasts: {} });
    scan(s.w, p, passOf(s.w, rest[0]!), s.ctx);
    s.ctx.now += 3 * MIN;
    scan(s.w, p, passOf(s.w, rest[1]!), s.ctx);
    scan(s.w, p, passOf(s.w, rest[1]!), s.ctx);
    expect(scan(s.w, p, passOf(s.w, rest[2]!), s.ctx)).toMatchObject({ kind: "toast", left: 1 });
    scan(s.w, p, passOf(s.w, rest[3]!), s.ctx);
    expect(p.score).toBe(2);
  });

  test("een andere opdracht mag één keer", () => {
    const s = start();
    const p = s.players[0]!;
    give(s, p, { type: "toast", word: "x", toasts: {} });
    reportGone(s.w, p, s.ctx);
    expect(missionOf(s.game, p.id)!.type).not.toBe("toast");
    expect(() => reportGone(s.w, p, s.ctx)).toThrow(/één keer/);
  });

  test("alle nieuwe opdrachten komen voor, en zonder locaties geen enkele", () => {
    const types = (places: boolean) => {
      const seen = new Set<string>();
      for (let seed = 0; seed < 40; seed++) {
        const s = setup(5, seed, places);
        for (const round of [1, 2, 3]) {
          admin.startRound(s.w, round, s.ctx);
          if (places) scan(s.w, s.players[0]!, s.w.cards.find((c) => c.kind === "place")!.code, s.ctx);
          s.players.forEach((p) => meView(s.w, p, s.ctx));
        }
        s.game.missions.forEach((m) => seen.add(m.type));
      }
      return [...seen].sort();
    };
    expect(types(true)).toEqual(["contact", "intercept", "regular", "search", "shadow", "toast", "word"]);
    expect(types(false)).toEqual(["contact", "intercept", "search"]);
  });

  test("beheer: aanvullen, hernoemen, uitzetten", () => {
    const s = start();
    admin.addPlaces(s.w, s.ctx);
    expect(s.w.cards.filter((c) => c.kind === "place")).toHaveLength(8);
    s.game.missions = [];
    admin.setPlace(s.w, s.at("stock"), " De  zolder ", "stock", false);
    expect(s.go(s.players[0]!, "stock")).toMatchObject({ name: "De zolder", active: false });
    expect(s.game.visits).toHaveLength(0);
    expect(() => admin.setPlace(s.w, s.at("stock"), "", "stock", true)).toThrow(/naam/);
  });

  test("een spel uit een oudere versie blijft werken", () => {
    const s = start();
    const old = JSON.parse(JSON.stringify(s.w));
    for (const k of ["visits", "letters", "meets"]) delete old.game[k];
    for (const p of old.game.players) for (const k of ["chips", "disguises", "chipAt", "used"]) delete p[k];
    const w = upgrade(old);
    expect(scan(w, w.game!.players[0]!, s.at("bar"), s.ctx)).toMatchObject({ kind: "place", active: true });
  });
});
