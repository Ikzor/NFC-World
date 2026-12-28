import { describe, expect, test } from "vitest";
import {
  actAtPlace, writeInBook, dropMission, resumeMission, admin, answerShadow, claimWord, confirmWord, upgrade, answerPass, claimCard, crackLocker, emptyWorld, join, leave, meView, openLocker, recover, releasePings, reportGone, scan,
  setPresent, toastWith, type Ctx, type Player, type WorldState,
  type Mission,
} from "../src/game/engine";

const MIN = 60_000;
/** De missies van de laatste ping */
const missionOf = (game: NonNullable<WorldState["game"]>, id: string) => game.missions.find((m) => m.wave === game.wave && m.playerId === id);
const ping = (w: WorldState, ctx: Ctx, kind: "mission" | "hint" = "mission") => admin.addPing(w, { kind, text: "", at: null, repeat: null }, ctx);
const viewOf = (w: WorldState, p: Player, ctx: Ctx) => meView(w, p, ctx).missions[0]!;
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

/** Een set met genoeg passen voor n spelers */
function createSet(w: WorldState, n: number, ctx: Ctx) {
  admin.createSet(w, ctx);
  const passes = w.cards.filter((c) => c.kind === "pass");
  if (passes.length < n) admin.addCards(w, "pass", n - passes.length, ctx);
  else for (const c of passes.slice(n)) admin.deleteCard(w, c.code);
}

function setup(n = 5, seed = 1, places = false) {
  const ctx = seeded(seed);
  const w = emptyWorld();
  createSet(w, n, ctx);
  for (const c of w.cards.filter((c) => c.kind === "secret")) admin.setSecret(w, c.code, `plek ${c.number}`, c.content, "");
  if (places) admin.addPlaces(w, ctx);
  admin.newGame(w, 10, ctx);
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
const lockersCode = (w: WorldState) => w.cards.find((c) => c.action === "lockers")!.code;

/** Zoekt een verdeling met een jager van beide soorten op hetzelfde contact */
function duel() {
  const s = setup();
  ping(s.w, s.ctx);
  s.players.forEach((p) => meView(s.w, p, s.ctx));
  const a = s.game.missions.find((m) => m.type === "contact")!;
  const b = s.game.missions.find((m) => m.type === "intercept" && m.contactId === a.contactId)!;
  const get = (id: string) => s.players.find((p) => p.id === id)!;
  return { ...s, hunter: get(a.playerId), rival: get(b.playerId), contact: get(a.contactId!) };
}

test("de set vraagt geen aantal spelers; aanvullen laat alles staan en passen komen los erbij", () => {
  const ctx = seeded(1);
  const w = emptyWorld();
  admin.createSet(w, ctx);
  expect(w.cards.map((c) => c.kind).sort()).toEqual(["door", "game", "pass", "pass", "pass", "pass", "place", "secret", "secret"]);
  const codes = w.cards.map((c) => c.code);
  admin.createSet(w, ctx);
  expect(w.cards.map((c) => c.code)).toEqual(codes);
  admin.addCards(w, "pass", 40, ctx);
  expect(w.cards.filter((c) => c.kind === "pass").at(-1)!.number).toBe(44);
  // Een set van voor de uitlogkaart krijgt alleen die erbij
  admin.deleteCard(w, w.cards.find((c) => c.kind === "door")!.code);
  admin.createSet(w, ctx);
  expect(w.cards).toHaveLength(49);
  expect(() => admin.addCards(w, "pass", 0, ctx)).toThrow();
});

test("uitlogkaart: afmelden na bevestiging, de pas komt vrij, en terugkomen kan", () => {
  const { w, ctx, hunter, contact, game } = duel();
  const door = w.cards.find((c) => c.kind === "door")!.code;
  const pass = passOf(w, contact);
  expect(scan(w, contact, door, ctx)).toEqual({ kind: "door", present: true });
  expect(contact.present).toBe(true);
  expect(() => leave(w, contact, pass, ctx)).toThrow(/uitlogkaart/);
  expect(leave(w, contact, door, ctx)).toMatch(/pas terug/);
  expect(() => leave(w, contact, door, ctx)).toThrow(/al afgemeld/);
  expect(game.missions.some((m) => !m.done && m.playerId === hunter.id && m.contactId === contact.id)).toBe(false);
  expect(scan(w, hunter, pass, ctx)).toMatchObject({ kind: "unclaimed" });
  setPresent(w, contact, true, ctx);
  claimCard(w, contact, pass);
  expect(meView(w, contact, ctx)).toMatchObject({ present: true, hasPass: true });
});

test("5 spelers: 2 keer contact, 2 keer onderscheppen, 1 keer zoeken", () => {
  for (let seed = 0; seed < 200; seed++) {
    const { w, ctx, players, game } = setup(5, seed);
    ping(w, ctx);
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
      ping(w, ctx);
      for (let step = 0; step < n * 3; step++) {
        const p = players[Math.floor(ctx.rand() * players.length)]!;
        const r = ctx.rand();
        if (r < 0.1) setPresent(w, p, !p.present, ctx);
        else if (r < 0.15 && players.length < n + 3) players.push(addPlayer(w, gameCard, `Laat ${players.length}`, ctx));
        else if (r < 0.2) { try { reportGone(w, p, missionOf(game, p.id)?.id ?? "", ctx); } catch { /* mag niet altijd */ } }
        else if (r < 0.5 && seed % 2 === 1) scan(w, p, w.cards.filter((c) => c.kind === "place")[Math.floor(ctx.rand() * 8)]!.code, ctx);
        else meView(w, p, ctx);
        ctx.now += 10_000;
        const withPass = new Set(w.cards.filter((c) => c.kind === "pass").map((c) => game.owners[c.code]));
        for (const m of game.missions) {
          if (m.done) continue;
          if (m.targetId && !players.find((x) => x.id === m.targetId)?.present) problems.push(`avond ${seed}: doelwit is weg`);
          if (!m.contactId) continue;
          const contact = players.find((x) => x.id === m.contactId);
          const good = contact?.present && contact.id !== m.playerId && withPass.has(contact.id)
            && !m.candidates.includes(m.playerId) && (m.type === "intercept" || m.candidates.includes(contact.id));
          if (!good) problems.push(`avond ${seed}, ping ${round}, stap ${step}`);
        }
      }
      ctx.now += 30 * MIN;
    }
    const all = game.players.map((p) => p.codename);
    if (new Set(all).size !== all.length) problems.push(`avond ${seed}: dubbele codenaam`);
  }
  expect(problems).toEqual([]);
});

describe("kleine groepen", () => {
  test.each([[2, 6], [3, 7], [4, 8]])("%i spelers: elke missie is haalbaar, en de eerste komt altijd", (n, cards) => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      const places = seed % 2 === 1;
      const { w, ctx, players, game } = setup(n, seed, places);
      if (seed % 4 < 2) for (const c of w.cards) c.place = ""; // zonder raadsels
      for (const round of [1, 2, 3]) {
        ping(w, ctx);
        for (const p of players) {
          if (places) scan(w, p, w.cards.find((c) => c.kind === "place")!.code, ctx);
          meView(w, p, ctx);
          const m = missionOf(game, p.id);
          if (!m) { if (round === 1) problems.push(`avond ${seed}, ping ${round}: geen missie`); continue; }
          seen.add(m.type);
          if (m.type === "contact" && m.candidates.length < 2) problems.push(`avond ${seed}: niets te raden`);
          if (m.type === "toast" && n < 4) problems.push(`avond ${seed}: te weinig gasten om te proosten`);
        }
        ctx.now += 30 * MIN;
      }
    }
    expect(problems).toEqual([]);
    const types = ["contact", "intercept", "regular", "search", "shadow", "toast", "word"];
    expect([...seen].sort()).toEqual(types.filter((t) => !(t === "contact" && n < 3) && !(t === "toast" && n < 4)));
  });

  test("2 spelers: het kluisje geeft de codenaam, daarna de pas", () => {
    const { w, ctx, players } = setup(2);
    const [a, b] = players as [Player, Player];
    ping(w, ctx);
    expect(viewOf(w, a, ctx).type).toBe("intercept");
    const v = openLocker(w, a, lockersCode(w), b.id, ctx);
    if (v.kind !== "locker") throw new Error();
    crackLocker(w, a, lockersCode(w), b.id, { answer: v.options.find((o) => Object.values(b.cover).includes(o))! }, ctx);
    answerPass(w, a, passOf(w, b), meView(w, a, ctx).known[0]!.codename, ctx);
    expect([a.chips, b.chips]).toEqual([3, 3]);
    expect(meView(w, a, ctx)).toMatchObject({ missions: [], finished: [{ type: "intercept", note: null }] });
  });

  test("2 spelers: de ander duwt je uit de bezoekerslijst", () => {
    const { w, ctx, players, game } = setup(2, 1, true);
    const [a, b] = players as [Player, Player];
    ping(w, ctx);
    const [x, y, z] = w.cards.filter((c) => c.kind === "place").map((c) => c.code) as [string, string, string];
    game.missions.push({ id: "m", wave: 1, playerId: a.id, type: "regular", contactId: null, candidates: [], secretCode: null,
      assignedAt: ctx.now, bonusHints: 0, reportedGone: false, done: false, places: [x, y, z] });
    const go = (p: Player, code: string) => { ctx.now += 1000; scan(w, p, code, ctx); };
    go(a, x); go(b, x); go(a, y); go(a, z);
    expect(a.chips).toBe(2);
    go(a, x);
    expect(a.chips).toBe(3);
  });
});

describe("pas scannen", () => {
  test("de eerste krijgt een fiche en een feit, de tweede een lege envelop", () => {
    const { w, ctx, hunter, rival, contact } = duel();
    const pass = passOf(w, contact);
    const name = contact.codename;
    expect(answerPass(w, rival, pass, "Foutnaam", ctx)).toMatch(/klopt niet/);
    expect(answerPass(w, rival, pass, ` ${name.toUpperCase()} `, ctx)).toMatch(/gelukt/);
    expect(answerPass(w, hunter, pass, name, ctx)).toContain(rival.codename);
    expect(answerPass(w, hunter, pass, name, ctx)).toMatch(/kennen elkaar al/);
    expect([rival.chips, hunter.chips, contact.chips]).toEqual([3, 2, 4]);
    expect([rival.notes.length, hunter.notes.length]).toEqual([1, 0]);
    expect(meView(w, hunter, ctx).known).toEqual([{ name: contact.name, codename: name }]);
  });
  test("na drie fouten even dicht", () => {
    const { w, ctx, rival, contact } = duel();
    const pass = passOf(w, contact);
    for (let i = 0; i < 3; i++) answerPass(w, rival, pass, "fout", ctx);
    expect(() => answerPass(w, rival, pass, contact.codename, ctx)).toThrow(/Te vaak/);
    ctx.now += 6 * MIN;
    expect(answerPass(w, rival, pass, contact.codename, ctx)).toMatch(/gelukt/);
  });
  test("vooruitlopen: aanspreken mag zonder missie, en telt mee als de missie komt", () => {
    const { w, ctx, players, game } = setup(2);
    const [a, b] = players as [Player, Player];
    expect(answerPass(w, a, passOf(w, b), b.codename, ctx)).toMatch(/Nieuw in je dossier/);
    expect([a.chips, b.chips]).toEqual([2, 3]);
    ping(w, ctx);
    expect(meView(w, a, ctx)).toMatchObject({ missions: [], finished: [{ type: "intercept", note: "Dat wist u al. Indrukwekkend." }] });
    expect(a.chips).toBe(3);
    expect(game.missions).toHaveLength(1);
  });
});

describe("kluisjes", () => {
  test("goed antwoord toont de codenaam, eigenaar weet niet wie", () => {
    const { w, ctx, rival, contact } = duel();
    const code = lockersCode(w);
    const view = openLocker(w, rival, code, contact.id, ctx);
    if (view.kind !== "locker") throw new Error();
    expect(openLocker(w, rival, code, contact.id, ctx)).toEqual(view); // zelfde antwoorden bij herladen
    expect(new Set(view.options).size).toBe(4);
    const right = view.options.find((o) => Object.values(contact.cover).includes(o))!;
    crackLocker(w, rival, code, contact.id, { answer: right }, ctx);
    expect(openLocker(w, rival, code, contact.id, ctx)).toMatchObject({ codename: contact.codename });
    expect(contact.log[0]!.text).not.toContain(rival.name);
  });
  test("fout antwoord sluit 15 minuten en verraadt de dader; loper werkt dan nog", () => {
    const { w, ctx, rival, contact } = duel();
    const code = lockersCode(w);
    const view = openLocker(w, rival, code, contact.id, ctx);
    if (view.kind !== "locker") throw new Error();
    const wrong = view.options.find((o) => !Object.values(contact.cover).includes(o))!;
    crackLocker(w, rival, code, contact.id, { answer: wrong }, ctx);
    expect(contact.log[0]!.text).toContain(rival.name);
    expect(() => crackLocker(w, rival, code, contact.id, { answer: wrong }, ctx)).toThrow(/dicht/);
    expect(() => crackLocker(w, rival, code, contact.id, "picklock", ctx)).toThrow(/geen loper/);
    rival.picklocks = 1;
    expect(crackLocker(w, rival, code, contact.id, "picklock", ctx)).toBe("Gekraakt!");
    expect(rival.picklocks).toBe(0);
  });
});

test("elk kaartje van de kluisjes toont iedereen behalve jezelf, zonder codenamen", () => {
  const { w, ctx, players, contact } = duel();
  admin.addPlace(w, "De zolder", "lockers", ctx);
  const extra = w.cards.at(-1)!.code;
  for (const code of [lockersCode(w), extra]) {
    const view = scan(w, players[0]!, code, ctx);
    if (view.kind !== "place") throw new Error();
    expect(view.lockers.map((a) => a.name)).toEqual(players.slice(1).map((p) => p.name));
    expect(JSON.stringify(view)).not.toContain(contact.codename);
    // Zonder andere locaties spelen fiches en sporen niet mee
    expect(view.trace).toBeNull();
  }
  expect(meView(w, players[0]!, ctx).chips).toBeNull();
  expect(() => openLocker(w, players[0]!, extra, players[0]!.id, ctx)).toThrow(/eigen kluisje/);
  expect(() => openLocker(w, players[0]!, passOf(w, contact), contact.id, ctx)).toThrow(/geen kluisjes/);
});

test("de laatste kluisjes gaan niet dicht zolang iemand er een codenaam moet vinden", () => {
  const { w, ctx } = duel();
  const code = lockersCode(w);
  expect(() => admin.setPlace(w, code, "De kluisjes", "lockers", false, "")).toThrow(/nodig/);
  expect(() => admin.setPlace(w, code, "De kluisjes", "bar", true, "")).toThrow(/nodig/);
  expect(() => admin.deleteCard(w, code)).toThrow(/in gebruik/);
  admin.setPlace(w, code, "De garderobe", "lockers", true, "Hang je jas op.");
  admin.addPlace(w, "De zolder", "lockers", ctx);
  admin.setPlace(w, code, "De garderobe", "lockers", false, "");
});

test("zonder kluisjes komt er geen missie die ze nodig heeft", () => {
  for (const n of [2, 5]) for (let seed = 0; seed < 20; seed++) {
    const { w, ctx, players, game } = setup(n, seed, true);
    admin.setPlace(w, lockersCode(w), "De kluisjes", "lockers", false, "");
    for (let i = 0; i < 4; i++) { ping(w, ctx); players.forEach((p) => meView(w, p, ctx)); }
    expect(game.missions.length).toBeGreaterThan(0);
    expect(game.missions.some((m) => m.type === "intercept")).toBe(false);
  }
});

test("kluiskaarten uit 0.11 worden locaties, met dezelfde code en bezoekers", () => {
  const { w, ctx, players } = setup(5, 1, true);
  const card = w.cards.find((c) => c.action === "lockers")!;
  scan(w, players[1]!, card.code, ctx);
  const old = JSON.parse(JSON.stringify(w).replaceAll(card.code, "vault"));
  const c = old.cards.find((x: { code: string }) => x.code === "vault");
  for (const k of ["name", "action", "enabled"]) delete c[k];
  Object.assign(c, { code: card.code, kind: "vault", number: 1 });
  old.cards.push({ ...c, code: "tweede", number: 2 });
  const next = upgrade(old, ctx);
  expect(next.cards.filter((x) => x.action === "lockers").map((x) => [x.code, x.name, x.enabled]))
    .toEqual([[card.code, "De kluisjes", true], ["tweede", "De kluisjes 2", true]]);
  const view = scan(next, next.game!.players[0]!, card.code, ctx);
  expect(view).toMatchObject({ kind: "place", visitors: [{ name: players[1]!.codename }] });
  expect(JSON.stringify(next)).not.toMatch(/"vault"/);
});

test("geheime kaart: missie gelukt, inhoud één keer", () => {
  const { w, ctx, players, game } = duel();
  const m = game.missions.find((x) => x.type === "search")!;
  const p = players.find((x) => x.id === m.playerId)!;
  expect(scan(w, p, m.secretCode!, ctx)).toMatchObject({ first: true });
  expect(m.done).toBe(true);
  const kit = [p.chips, p.picklocks, p.notes.length];
  expect(p.chips).toBe(3);
  expect(scan(w, p, m.secretCode!, ctx)).toMatchObject({ first: false });
  expect([p.chips, p.picklocks, p.notes.length]).toEqual(kit);
});

test("extra hint na 10 minuten", () => {
  const { w, ctx, hunter, rival, contact } = duel();
  expect(viewOf(w, hunter, ctx).facts).toHaveLength(1);
  expect(viewOf(w, rival, ctx).hints).toHaveLength(0);
  ctx.now += 10 * MIN;
  expect(viewOf(w, hunter, ctx).facts).toHaveLength(2);
  expect(viewOf(w, rival, ctx).hints).toHaveLength(1);
  expect(JSON.stringify(meView(w, rival, ctx))).not.toContain(contact.codename);
});

test("vertrekt het contact, dan krijgen beide jagers samen een nieuw contact", () => {
  const { w, ctx, game, hunter, rival, contact } = duel();
  setPresent(w, contact, false, ctx);
  const [a, b] = [missionOf(game, hunter.id)!, missionOf(game, rival.id)!];
  expect(a.contactId).not.toBe(contact.id);
  expect(a.contactId).toBe(b.contactId);
});

describe("missies en hints per ping", () => {
  test("geen ping, geen missie; oude missies en de codenaam blijven staan", () => {
    const { w, ctx, players } = setup();
    const p = players[0]!;
    const name = p.codename;
    expect(meView(w, p, ctx).missions).toEqual([]);
    ping(w, ctx);
    const first = viewOf(w, p, ctx).id;
    ctx.now += 5 * 60 * MIN;
    ping(w, ctx);
    expect(meView(w, p, ctx).missions.map((m) => m.id)).toContain(first);
    expect(meView(w, p, ctx).missions).toHaveLength(2);
    expect(meView(w, p, ctx).codename).toBe(name);
  });
  test("wie later komt, krijgt meteen een missie", () => {
    const { w, ctx, gameCard } = setup();
    ping(w, ctx);
    expect(meView(w, addPlayer(w, gameCard, "Laat", ctx), ctx).missions).toHaveLength(1);
  });
  test("hintping: liefst een raadsel dat bijna niemand vond, nooit twee keer hetzelfde", () => {
    const { w, ctx, players } = setup();
    const [one, two] = w.cards.filter((c) => c.kind === "secret");
    scan(w, players[1]!, one!.code, ctx);
    ping(w, ctx, "hint");
    expect(players[0]!.notes[0]).toContain(two!.place);
    ping(w, ctx, "hint");
    expect(players[0]!.notes[0]).toContain(one!.place);
    ping(w, ctx, "hint");
    expect(new Set(players[0]!.notes).size).toBe(3);
    expect(w.game!.wave).toBe(0);
  });
  test("herhalen: om de zoveel minuten, zonder inhaalslag, en klaar is klaar", () => {
    const { w, ctx } = setup();
    admin.addPing(w, { kind: "mission", text: "", at: null, repeat: { minutes: 60, left: 2 } }, ctx);
    const next = () => w.game!.pings.filter((p) => !p.sent);
    expect(next().map((p) => p.at)).toEqual([ctx.now + 60 * MIN]);
    ctx.now += 200 * MIN;
    releasePings(w, ctx);
    expect(w.game!.wave).toBe(2);
    expect(next()).toHaveLength(1);
    expect(next()[0]!.at).toBeGreaterThan(ctx.now);
    ctx.now += 60 * MIN;
    releasePings(w, ctx);
    expect([w.game!.wave, next().length]).toEqual([3, 0]);
    expect(() => admin.addPing(w, { kind: "mission", text: "", at: null, repeat: { minutes: 1, left: 2 } }, ctx)).toThrow(/minstens 5/);
  });
  test("napraten: geplande pings vervallen, scannen kan gewoon door", () => {
    const { w, ctx, players } = setup();
    admin.addPing(w, { kind: "mission", text: "", at: ctx.now + MIN, repeat: null }, ctx);
    admin.setTalk(w, true);
    expect(w.game!.pings).toEqual([]);
    expect(meView(w, players[0]!, ctx).talk).toBe(true);
    expect(answerPass(w, players[0]!, passOf(w, players[1]!), players[1]!.codename, ctx)).toMatch(/klopt/);
  });
});

test("aanmelden: naam uniek, alleen via gamekaart, herstelcode werkt", () => {
  const { w, ctx, players, gameCard } = setup();
  expect(() => join(w, gameCard, "speler 1", ctx)).toThrow(/bezet/);
  expect(() => join(w, passOf(w, players[0]!), "Nieuw", ctx)).toThrow(/gamekaart/);
  expect(recover(w, players[2]!.recovery.toLowerCase())).toBe(players[2]);
});

test("beheer ziet geen codenamen, zodat de beheerder kan meespelen", () => {
  const { w, ctx, contact } = duel();
  expect(JSON.stringify(admin.view(w, ctx))).not.toContain(contact.codename);
});

test("testspelers: vier met pas, herhalen voegt niets toe, sleutels alleen van testspelers", () => {
  const ctx = seeded(1);
  const w = emptyWorld();
  createSet(w, 5, ctx);
  admin.newGame(w, 10, ctx);
  admin.addTesters(w, 4, ctx);
  admin.addTesters(w, 4, ctx);
  const me = addPlayer(w, w.cards.find((c) => c.kind === "game")!.code, "Ruben", ctx);
  ping(w, ctx);
  expect(w.game!.players.map((p) => meView(w, p, ctx).hasPass)).toEqual(Array(5).fill(true));
  const view = admin.view(w, ctx);
  expect(view.testers).toHaveLength(4);
  expect(JSON.stringify(view)).not.toContain(me.token);
});

describe("locaties", () => {
  const start = (n = 5) => {
    const s = setup(n, 1, true);
    ping(s.w, s.ctx);
    const at = (action: string) => s.w.cards.find((c) => c.action === action)!.code;
    const go = (p: Player, action: string) => {
      const v = scan(s.w, p, at(action), s.ctx);
      if (v.kind !== "place") throw new Error();
      return v;
    };
    const code = (p: Player) => p.codename;
    return { ...s, at, go, code };
  };
  const give = (s: ReturnType<typeof start>, p: Player, mission: object) => {
    s.game.missions = s.game.missions.filter((m) => m.playerId !== p.id);
    s.game.missions.push({
      id: "m", wave: 1, playerId: p.id, type: "regular", contactId: null, candidates: [], secretCode: null,
      assignedAt: s.ctx.now, bonusHints: 0, reportedGone: false, done: false, ...mission,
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
    expect(() => actAtPlace(s.w, a, s.at("stock"), { what: "use" }, s.ctx)).toThrow(/nog niet/);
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

  test("tuin: samen binnen 2 minuten, één keer per paar", () => {
    const s = start();
    const [a, b, c] = s.players as [Player, Player, Player];
    s.go(a, "meeting");
    s.go(b, "meeting");
    s.go(a, "meeting");
    expect([a.chips, b.chips]).toEqual([3, 3]);
    ping(s.w, s.ctx);
    s.go(a, "meeting");
    expect(a.chips).toBe(3);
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
    actAtPlace(s.w, p, s.at("mailbox"), { what: "letter", sentence: "Vertrouw {naam} niet.", about: s.players[1]!.id }, s.ctx);
    expect(s.go(s.players[2]!, "mailbox").letter).toBe("Vertrouw Speler 2 niet.");
    expect(() => actAtPlace(s.w, p, s.at("mailbox"), { what: "letter", sentence: "Vertrouw {naam} niet.", about: p.id }, s.ctx)).toThrow(/nog niet/);
  });

  test("stamgast: drie lijsten tegelijk, waaronder de kluisjes", () => {
    const s = start();
    const p = s.players[0]!;
    give(s, p, { type: "regular", places: [s.at("bar"), s.at("lab"), s.at("lockers")] });
    s.go(p, "bar");
    s.go(p, "lab");
    expect(p.chips).toBe(2);
    scan(s.w, p, lockersCode(s.w), s.ctx);
    expect(p.chips).toBe(3);
  });

  test("schaduw: alleen de laatste herkenbare plek is goed", () => {
    const s = start();
    const [p, target] = s.players as [Player, Player];
    s.go(target, "bar");
    s.ctx.now += 1000;
    s.go(target, "lab");
    give(s, p, { type: "shadow", targetId: target.id });
    expect(answerShadow(s.w, p, "m", s.at("bar"), s.ctx)).toMatch(/Nee/);
    expect(() => answerShadow(s.w, p, "m", s.at("lab"), s.ctx)).toThrow(/Wacht/);
    s.ctx.now += 6 * MIN;
    answerShadow(s.w, p, "m", s.at("lab"), s.ctx);
    expect(p.chips).toBe(3);
  });

  test("wachtwoord: pas punten na bevestiging door het doelwit", () => {
    const s = start();
    const [p, target, other] = s.players as [Player, Player, Player];
    give(s, p, { type: "word", targetId: target.id, word: "augurk" });
    claimWord(s.w, p, "m");
    expect(p.chips).toBe(2);
    expect(meView(s.w, target, s.ctx).confirm).toEqual([{ id: "m", name: p.name, word: "augurk" }]);
    expect(() => confirmWord(s.w, other, "m", true, s.ctx)).toThrow();
    confirmWord(s.w, target, "m", true, s.ctx);
    expect(p.chips).toBe(3);
  });

  test("proost: drie passen binnen twee minuten", () => {
    const s = start();
    const [p, ...rest] = s.players as [Player, ...Player[]];
    give(s, p, { type: "toast", word: "ridder Rookworst", toasts: {} });
    expect(scan(s.w, p, passOf(s.w, rest[0]!), s.ctx)).toMatchObject({ kind: "pass", toast: "ridder Rookworst" });
    toastWith(s.w, p, passOf(s.w, rest[0]!), s.ctx);
    s.ctx.now += 3 * MIN;
    toastWith(s.w, p, passOf(s.w, rest[1]!), s.ctx);
    toastWith(s.w, p, passOf(s.w, rest[1]!), s.ctx);
    expect(toastWith(s.w, p, passOf(s.w, rest[2]!), s.ctx).card).toMatchObject({ kind: "toast", left: 1 });
    toastWith(s.w, p, passOf(s.w, rest[3]!), s.ctx);
    expect(p.chips).toBe(3);
  });

  test("een andere opdracht mag één keer", () => {
    const s = start();
    const p = s.players[0]!;
    give(s, p, { type: "toast", word: "x", toasts: {} });
    reportGone(s.w, p, missionOf(s.game, p.id)!.id, s.ctx);
    expect(missionOf(s.game, p.id)!.type).not.toBe("toast");
    expect(() => reportGone(s.w, p, missionOf(s.game, p.id)!.id, s.ctx)).toThrow(/één keer/);
  });

  test("alle nieuwe opdrachten komen voor, en zonder locaties geen enkele", () => {
    const types = (places: boolean) => {
      const seen = new Set<string>();
      for (let seed = 0; seed < 40; seed++) {
        const s = setup(5, seed, places);
        for (const round of [1, 2, 3]) {
          ping(s.w, s.ctx);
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
    expect(s.w.cards.filter((c) => c.kind === "place")).toHaveLength(10);
    s.game.missions = [];
    admin.setPlace(s.w, s.at("stock"), " De  zolder ", "stock", false, "");
    expect(s.go(s.players[0]!, "stock")).toMatchObject({ name: "De zolder", active: false });
    expect(s.game.visits).toHaveLength(0);
    expect(() => admin.setPlace(s.w, s.at("stock"), "", "stock", true, "")).toThrow(/naam/);
  });

  test("na een halfuur mag een actie weer", () => {
    const s = start();
    const p = s.players[0]!;
    s.go(p, "stock");
    actAtPlace(s.w, p, s.at("stock"), { what: "use" }, s.ctx);
    expect(s.go(p, "stock").againAt).toBe(s.ctx.now + 30 * MIN);
    s.ctx.now += 30 * MIN;
    expect(s.go(p, "stock").againAt).toBeNull();
    actAtPlace(s.w, p, s.at("stock"), { what: "use" }, s.ctx);
    expect(p.disguises).toBe(2);
  });
});

test("een lopend spel uit de tijd van de rondes gaat door zonder rondes", () => {
  const s = setup();
  const old = JSON.parse(JSON.stringify(s.w));
  const g = old.game;
  for (const k of ["wave", "talk", "vaultQuestions", "visits", "letters", "meets", "pings", "push"]) delete g[k];
  Object.assign(g, { round: 2, roundEndsAt: 5, roundMinutes: 30, finished: false, vaultOptions: {}, missions: [{ round: 1, playerId: "x" }] });
  for (const p of g.players) {
    for (const k of ["codename", "met", "chips", "disguises", "chipAt", "used"]) delete p[k];
    Object.assign(p, { score: 4, cracked: ["1:abc"], codenames: { 1: `Een${p.name}`, 2: `Twee${p.name}` } });
  }
  const w = upgrade(old, s.ctx);
  const p = w.game!.players[0]!;
  const me = meView(w, p, s.ctx);
  expect(me).toMatchObject({ codename: "TweeSpeler 1", hasPass: true, known: [] });
  expect(me.missions).toHaveLength(1);
  expect(JSON.stringify(w)).not.toMatch(/score|round/);
  expect(upgrade(w, s.ctx)).toBe(w);
});

describe("verhaal uit beheer", () => {
  test("een andere afzender geldt voor nieuwe missies en berichten, niet voor oude", () => {
    const { w, ctx, players } = setup();
    ping(w, ctx);
    expect(viewOf(w, players[0]!, ctx).from).toBe("de Dienst");
    admin.setTexts(w, { sender: " dokter Kalm ", mission: "Tijd voor ontspanning." });
    ping(w, ctx);
    const me = meView(w, players[0]!, ctx);
    expect(me.missions.map((m) => m.from)).toEqual(["dokter Kalm", "de Dienst"]);
    expect(me.pings.map((p) => [p.from, p.text])).toContainEqual(["dokter Kalm", "Tijd voor ontspanning."]);
  });
  test("een klaargezette ping gebruikt de tekst van het moment zelf", () => {
    const { w, ctx } = setup();
    admin.addPing(w, { kind: "hint", text: "", at: ctx.now + MIN, repeat: null }, ctx);
    admin.setTexts(w, { hint: "Psst." });
    ctx.now += MIN;
    releasePings(w, ctx);
    expect(w.game!.pings[0]!.text).toBe("Psst.");
  });
  test("blijft staan bij een nieuw spel, leeg geeft de beginwaarde terug, onbekende velden tellen niet", () => {
    const { w, ctx } = setup();
    admin.setTexts(w, { words: " banaan \n\n peer ", title: "Hoi", onzin: "x" });
    admin.newGame(w, 10, ctx);
    expect(admin.view(w, ctx).texts).toMatchObject({ words: "banaan\npeer", title: "Hoi" });
    admin.setTexts(w, { words: " \n ", title: "" });
    expect(w.texts).toEqual({});
    expect(() => admin.setTexts(w, { sender: "x".repeat(41) })).toThrow(/afzender/);
  });
  test("eigen tekst van een verstopt kaartje komt in het dossier", () => {
    const { w, ctx, players } = setup();
    const p = players[0]!;
    const card = w.cards.find((c) => c.kind === "secret")!;
    admin.setSecret(w, card.code, "achter de klok", "none", " Beste 000,\nkom niet. ");
    expect(scan(w, p, card.code, ctx)).toMatchObject({ story: "Beste 000,\nkom niet.", first: true });
    expect(p.notes).toEqual(["Beste 000,\nkom niet."]);
    expect(scan(w, p, card.code, ctx)).toMatchObject({ story: "Beste 000,\nkom niet.", first: false });
    expect(p.notes).toHaveLength(1);
  });
});

describe("gastenboek", () => {
  const start = () => {
    const s = setup(3, 1, true);
    return { ...s, code: s.w.cards.find((c) => c.action === "guestbook")!.code };
  };

  test("een berichtje blijft staan, ook na een nieuw spel", () => {
    const { w, ctx, players, code, gameCard } = start();
    expect(scan(w, players[0]!, code, ctx)).toMatchObject({ kind: "place", book: [] });
    writeInBook(w, players[0]!, code, " Leuk feest.\nDank! ", ctx);
    ctx.now += MIN;
    const { card } = writeInBook(w, players[1]!, code, "Tot snel", ctx);
    if (card.kind !== "place") throw new Error();
    expect(card.book.map((b) => [b.name, b.text])).toEqual([["Speler 2", "Tot snel"], ["Speler 1", "Leuk feest.\nDank!"]]);
    admin.newGame(w, 10, ctx);
    expect(scan(w, addPlayer(w, gameCard, "Later", ctx), code, ctx)).toMatchObject({ book: card.book });
    expect(() => writeInBook(w, w.game!.players[0]!, code, "  ", ctx)).toThrow(/tekens/);
  });

  test("het speelt niet mee en meldt niemand aan of af", () => {
    const { w, ctx, players, code, game } = start();
    scan(w, players[0]!, code, ctx);
    writeInBook(w, players[0]!, code, "Hoi", ctx);
    expect(game.visits).toHaveLength(0);
    expect(players[0]!.present).toBe(true);
    for (let i = 0; i < 6; i++) { ping(w, ctx); players.forEach((p) => meView(w, p, ctx)); }
    expect(game.missions.some((m) => m.places?.includes(code))).toBe(false);
    expect(() => join(w, code, "Nieuw", ctx)).toThrow(/gamekaart/);
    const lockers = lockersCode(w);
    expect(() => writeInBook(w, players[0]!, lockers, "Hoi", ctx)).toThrow(/geen gastenboek/);
  });
});

describe("missies weggooien", () => {
  test("weg blijft weg tot de volgende missieping, en toch doen haalt hem terug", () => {
    const { w, ctx, players } = setup(5);
    const p = players[0]!;
    ping(w, ctx);
    const m = meView(w, p, ctx).missions[0]!;
    expect(m.status).toBe("new");
    ctx.now += 11 * MIN;
    expect(meView(w, p, ctx).missions[0]!.status).toBe("busy");
    dropMission(w, p, m.id);
    expect(meView(w, p, ctx)).toMatchObject({ missions: [], dropped: [{ id: m.id, status: "dropped" }] });
    expect(() => dropMission(w, p, m.id)).toThrow(/al klaar/);
    expect(() => resumeMission(w, players[1]!, m.id, ctx)).toThrow();
    ping(w, ctx);
    expect(meView(w, p, ctx).missions).toHaveLength(1);
    resumeMission(w, p, m.id, ctx);
    expect(meView(w, p, ctx)).toMatchObject({ dropped: [] });
    expect(meView(w, p, ctx).missions).toHaveLength(2);
  });

  test("intussen toch gedaan telt meteen, en een vertrokken contact kan niet meer", () => {
    const { w, ctx, players, game } = setup(5);
    ping(w, ctx);
    players.forEach((p) => meView(w, p, ctx));
    const [m, n] = game.missions.filter((x) => x.contactId) as [Mission, Mission];
    const hunter = players.find((p) => p.id === m.playerId)!;
    const contact = players.find((p) => p.id === m.contactId)!;
    dropMission(w, hunter, m.id);
    answerPass(w, hunter, passOf(w, contact), contact.codename, ctx);
    expect(m.done).toBe(false);
    resumeMission(w, hunter, m.id, ctx);
    expect(m).toMatchObject({ done: true, known: true });

    const other = players.find((p) => p.id === n.playerId)!;
    dropMission(w, other, n.id);
    setPresent(w, players.find((p) => p.id === n.contactId)!, false, ctx);
    expect(() => resumeMission(w, other, n.id, ctx)).toThrow(/kan nu niet meer/);
    expect(meView(w, other, ctx).dropped).toHaveLength(1);
  });
});
