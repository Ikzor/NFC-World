import { describe, expect, test } from "vitest";
import {
  actAtPlace, admin, answerPass, claimCard, crackLocker, emptyWorld, join, leave, meView, openLocker, recover, releasePings, scan,
  setPresent, upgrade, writeInBook, type Ctx, type Player, type WorldState,
} from "../src/game/engine";
import { problemsOf } from "../src/game/lines";
import { can } from "../src/game/content";
import { EXAMPLES } from "../src/game/starters";
import { story } from "./fixture";

const MIN = 60_000;
const ping = (w: WorldState, ctx: Ctx) => admin.addPing(w, { kind: "hint", text: "", at: null, repeat: null }, ctx);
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
  else for (const c of passes.slice(n)) admin.deleteCard(w, c.code, ctx);
}

function setup(n = 5, seed = 1, places = false) {
  const ctx = seeded(seed);
  const w = emptyWorld();
  createSet(w, n, ctx);
  for (const c of w.cards.filter((c) => c.kind === "secret")) admin.setSecret(w, c.code, `plek ${c.number}`, c.content, "");
  if (places) admin.addPlaces(w, ctx);
  admin.newGame(w, ctx);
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
const lockersCode = (w: WorldState) => w.cards.find((c) => can(c, "lockers"))!.code;
const example = (kind: string) => EXAMPLES.find((x) => x.was === kind)!;

function duel() {
  const s = setup();
  const [hunter, rival, contact] = s.players as [Player, Player, Player];
  return { ...s, hunter, rival, contact };
}

const start = (n = 5) => {
  const s = setup(n, 1, true);
  const at = (action: string) => s.w.spots!.find((x) => x.id === example(action).id)!.card!;
  const go = (p: Player, action: string) => {
    const v = scan(s.w, p, at(action), s.ctx);
    if (v.kind !== "place") throw new Error();
    return v;
  };
  const code = (p: Player) => p.codename;
  return { ...s, at, go, code };
};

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
  admin.deleteCard(w, w.cards.find((c) => c.kind === "door")!.code, ctx);
  admin.createSet(w, ctx);
  expect(w.cards).toHaveLength(49);
  expect(() => admin.addCards(w, "pass", 0, ctx)).toThrow();
});

test("uitlogkaart: afmelden na bevestiging, de pas komt vrij, en terugkomen kan", () => {
  const { w, ctx, hunter, contact } = duel();
  const door = w.cards.find((c) => c.kind === "door")!.code;
  const pass = passOf(w, contact);
  expect(scan(w, contact, door, ctx)).toEqual({ kind: "door", present: true });
  expect(contact.present).toBe(true);
  expect(() => leave(w, contact, pass, ctx)).toThrow(/uitlogkaart/);
  expect(leave(w, contact, door, ctx)).toMatch(/pas terug/);
  expect(() => leave(w, contact, door, ctx)).toThrow(/al afgemeld/);
  expect(scan(w, hunter, pass, ctx)).toMatchObject({ kind: "unclaimed" });
  setPresent(w, contact, true, ctx);
  claimCard(w, contact, pass);
  expect(meView(w, contact, ctx)).toMatchObject({ present: true, hasPass: true });
});

describe("pas scannen", () => {
  test("na drie fouten even dicht", () => {
    const { w, ctx, rival, contact } = duel();
    const pass = passOf(w, contact);
    for (let i = 0; i < 3; i++) answerPass(w, rival, pass, "fout", ctx);
    expect(() => answerPass(w, rival, pass, contact.codename, ctx)).toThrow(/Te vaak/);
    ctx.now += 6 * MIN;
    expect(answerPass(w, rival, pass, contact.codename, ctx)).toMatch(/klopt/);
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
  admin.savePlace(w, { name: "De zolder", enabled: true, offers: example("lockers").offers }, ctx);
  const extra = w.cards.at(-1)!.code;
  for (const code of [lockersCode(w), extra]) {
    const view = scan(w, players[0]!, code, ctx);
    if (view.kind !== "place") throw new Error();
    expect(view.lockers!.map((a) => a.name)).toEqual(players.slice(1).map((p) => p.name));
    expect(JSON.stringify(view)).not.toContain(contact.codename);
    // Zonder andere locaties spelen fiches en sporen niet mee
    expect(view.trace).toBeNull();
  }
  expect(meView(w, players[0]!, ctx).chips).toBeNull();
  expect(() => openLocker(w, players[0]!, extra, players[0]!.id, ctx)).toThrow(/eigen kluisje/);
  expect(() => openLocker(w, players[0]!, passOf(w, contact), contact.id, ctx)).toThrow(/geen kluisjes/);
});

test("kluiskaarten uit 0.11 worden locaties, met dezelfde code en bezoekers", () => {
  const { w, ctx, players } = setup(5, 1, true);
  const card = w.cards.find((c) => can(c, "lockers"))!;
  scan(w, players[1]!, card.code, ctx);
  const old = JSON.parse(JSON.stringify(w).replaceAll(card.code, "vault"));
  delete old.spots;
  const c = old.cards.find((x: { code: string }) => x.code === "vault");
  for (const k of ["name", "action", "enabled"]) delete c[k];
  Object.assign(c, { code: card.code, kind: "vault", number: 1 });
  old.cards.push({ ...c, code: "tweede", number: 2 });
  const next = upgrade(old, ctx);
  expect(next.cards.filter((x) => can(x, "lockers")).map((x) => [x.code, x.name, x.enabled]))
    .toEqual([[card.code, "De kluisjes", true], ["tweede", "De kluisjes 2", true]]);
  const view = scan(next, next.game!.players[0]!, card.code, ctx);
  expect(view).toMatchObject({ kind: "place", visitors: [{ name: players[1]!.codename }] });
  expect(JSON.stringify(next)).not.toMatch(/"vault"/);
});

describe("berichten en hints", () => {
  test("hintping: liefst een raadsel dat bijna niemand vond, nooit twee keer hetzelfde", () => {
    const { w, ctx, players } = setup();
    const [one, two] = w.cards.filter((c) => c.kind === "secret");
    scan(w, players[1]!, one!.code, ctx);
    ping(w, ctx);
    expect(players[0]!.notes[0]).toContain(two!.place);
    ping(w, ctx);
    expect(players[0]!.notes[0]).toContain(one!.place);
    ping(w, ctx);
    expect(new Set(players[0]!.notes).size).toBe(3);
  });
  test("herhalen: om de zoveel minuten, zonder inhaalslag, en klaar is klaar", () => {
    const { w, ctx } = setup();
    admin.addPing(w, { kind: "text", text: "Psst", at: null, repeat: { minutes: 60, left: 2 } }, ctx);
    const next = () => w.game!.pings.filter((p) => !p.sent);
    expect(next().map((p) => p.at)).toEqual([ctx.now + 60 * MIN]);
    ctx.now += 200 * MIN;
    releasePings(w, ctx);
    expect(w.game!.pings.filter((p) => p.sent)).toHaveLength(2);
    expect(next()).toHaveLength(1);
    expect(next()[0]!.at).toBeGreaterThan(ctx.now);
    ctx.now += 60 * MIN;
    releasePings(w, ctx);
    expect(next()).toHaveLength(0);
    expect(() => admin.addPing(w, { kind: "text", text: "Psst", at: null, repeat: { minutes: 1, left: 2 } }, ctx)).toThrow(/minstens 5/);
  });
  test("napraten: geplande pings vervallen, scannen kan gewoon door", () => {
    const { w, ctx, players } = setup();
    admin.addPing(w, { kind: "text", text: "Psst", at: ctx.now + MIN, repeat: null }, ctx);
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

describe("locaties", () => {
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
    actAtPlace(s.w, a, s.at("stock"), { what: "use", offer: "disguise" }, s.ctx);
    expect(() => actAtPlace(s.w, a, s.at("stock"), { what: "use", offer: "disguise" }, s.ctx)).toThrow(/nog niet/);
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

  test("bar en keuken: kosten en grenzen", () => {
    const s = start();
    const p = s.players[0]!;
    s.go(p, "bar");
    expect(() => actAtPlace(s.w, p, s.at("lab"), { what: "use", offer: "picklock" }, s.ctx)).toThrow(/Scan de locatie/);
    s.go(p, "lab");
    actAtPlace(s.w, p, s.at("lab"), { what: "use", offer: "picklock" }, s.ctx);
    expect([p.picklocks, p.chips]).toEqual([1, 0]);
    expect(() => actAtPlace(s.w, p, s.at("bar"), { what: "use", offer: "hint" }, s.ctx)).toThrow(/geen fiche/);
    p.chips = 1;
    s.go(s.players[1]!, "coats");
    expect(actAtPlace(s.w, p, s.at("bar"), { what: "peek", place: s.at("coats") }, s.ctx).message).toContain(s.code(s.players[1]!));
    // De WC is gewoon een plek: je laat er alleen een spoor achter
    expect(s.go(p, "mailbox")).toMatchObject({ offers: [], trace: "visible" });
    expect(() => actAtPlace(s.w, p, s.at("mailbox"), { what: "use", offer: "hint" }, s.ctx)).toThrow();
  });

  test("beheer: aanvullen, hernoemen, uitzetten", () => {
    const s = start();
    admin.addPlaces(s.w, s.ctx);
    expect(s.w.cards.filter((c) => c.kind === "place")).toHaveLength(10);
    admin.savePlace(s.w, { code: s.at("stock"), name: " De  zolder ", action: "stock", enabled: false }, s.ctx);
    expect(s.go(s.players[0]!, "stock")).toMatchObject({ name: "De zolder", active: false });
    expect(s.game.visits).toHaveLength(0);
    expect(() => admin.savePlace(s.w, { code: s.at("stock"), name: "", action: "stock", enabled: true }, s.ctx)).toThrow(/naam/);
  });

  test("na een halfuur mag een actie weer", () => {
    const s = start();
    const p = s.players[0]!;
    s.go(p, "stock");
    actAtPlace(s.w, p, s.at("stock"), { what: "use", offer: "disguise" }, s.ctx);
    expect(s.go(p, "stock").offers[0]!.againAt).toBe(s.ctx.now + 30 * MIN);
    s.ctx.now += 30 * MIN;
    expect(s.go(p, "stock").offers[0]!.againAt).toBeNull();
    actAtPlace(s.w, p, s.at("stock"), { what: "use", offer: "disguise" }, s.ctx);
    expect(p.disguises).toBe(2);
  });
});

describe("locaties zelf inrichten", () => {
  const knop = (get: string, more: object = {}) => ({ id: get, get, arg: "", label: "", cost: 0, wait: 0, ...more });
  function ball(offers: object[], more: object = {}) {
    const s = start();
    admin.importLines(s.w, story);
    admin.savePlace(s.w, { name: "De balzaal", action: "plain", story: "Glad parket.", enabled: true, offers, ...more }, s.ctx);
    const { code } = s.w.cards.at(-1)!;
    const p = s.players[0]!;
    const view = () => { const v = scan(s.w, p, code, s.ctx); if (v.kind !== "place") throw new Error("geen locatie"); return v; };
    const use = (offer: string) => actAtPlace(s.w, p, code, { what: "use", offer }, s.ctx).message;
    return { ...s, code, p, view, use };
  }

  test("elke soort knop geeft wat erop staat", () => {
    const s = ball([knop("hint"), knop("item", { arg: "steen" }), knop("chip"), knop("picklock"), knop("disguise"), knop("note", { arg: "Kijk omhoog." })]);
    expect(s.view()).toMatchObject({ name: "De balzaal", text: "Glad parket.", trace: "visible" });
    const chips = s.p.chips;
    expect(s.use("item")).toBe("Je hebt nu: De steen. Grijs.");
    for (const o of ["hint", "chip", "picklock", "disguise", "note"]) s.use(o);
    expect(s.p).toMatchObject({ items: ["steen"], chips: chips + 1, picklocks: 1, disguises: 1 });
    expect(s.p.notes).toContain("Kijk omhoog.");
    expect(s.p.notes).toHaveLength(2);
  });

  test("prijs, één keer per speler en wachttijd", () => {
    const s = ball([knop("picklock", { cost: 2, wait: null }), knop("chip", { wait: 10 })]);
    s.view();
    s.p.chips = 1;
    expect(() => s.use("picklock")).toThrow(/niet genoeg/);
    s.use("chip");
    expect(() => s.use("chip")).toThrow(/nog niet/);
    s.use("picklock");
    expect(s.p.chips).toBe(0);
    s.p.chips = 5;
    expect(() => s.use("picklock")).toThrow(/één keer/);
    expect(s.view().offers.map((o) => [o.gone, o.againAt !== null])).toEqual([[true, false], [false, true]]);
    s.ctx.now += 10 * MIN;
    s.use("chip");
  });

  test("een lijn aannemen; lukt het niet, dan kost het niets", () => {
    const s = ball([knop("line", { arg: "een", cost: 1 })]);
    s.view();
    s.p.chips = 2;
    expect(s.use("line")).toMatch(/nieuwe opdracht/);
    expect(s.p.chips).toBe(1);
    expect(s.game.runs.filter((r) => r.line === "een" && r.people.a === s.p.id)).toHaveLength(1);
    expect(() => s.use("line")).toThrow(/Kom later/);
    expect(s.p.chips).toBe(1);
    s.w.lines!.find((l) => l.id === "een")!.on = false;
    expect(s.view().offers).toEqual([]);
  });

  test("alleen kluisjes met een knop houdt ook een bezoek bij", () => {
    const s = setup();
    const card = s.w.cards.find((c) => can(c, "lockers"))!;
    admin.savePlace(s.w, { code: card.code, name: "De kluisjes", action: "lockers", enabled: true, offers: [knop("chip")] }, s.ctx);
    scan(s.w, s.players[0]!, card.code, s.ctx);
    expect(actAtPlace(s.w, s.players[0]!, card.code, { what: "use", offer: "chip" }, s.ctx).message).toMatch(/fiche/);
  });

  test("hernoemen en van soort wisselen breekt geen lijn", () => {
    const s = ball([]);
    const bar = s.at("bar");
    const save = (name: string, action: string) => admin.savePlace(s.w, { code: bar, name, action, story: "", enabled: true, offers: [] }, s.ctx);
    const line = () => problemsOf(s.w, s.w.lines!.find((l) => l.id === "een")!);
    const before = line();
    s.w.lines!.find((l) => l.id === "een")!.tasks[0]!.text = "Ga naar {bar}.";
    save("De kelder", "plain");
    s.w.lines!.find((l) => l.id === "een")!.tasks[1]!.text = "Ga naar {de kelder}.";
    save("De zolder", "plain");
    expect(line()).toEqual(before);
    expect(s.w.spots!.find((x) => x.id === "BAR")!.card).toBe(bar);
    expect(() => save("De balzaal", "plain")).toThrow(/al een locatie/);
  });

  test("weghalen: een eigen plek verdwijnt helemaal, tenzij een lijn hem noemt", () => {
    const s = ball([]);
    expect(s.w.spots!.some((x) => x.id === "BALZAAL")).toBe(true);
    admin.deleteCard(s.w, s.code, s.ctx);
    expect(s.w.spots!.some((x) => x.id === "BALZAAL")).toBe(false);
    admin.savePlace(s.w, { name: "De balzaal", action: "plain", enabled: true, offers: [] }, s.ctx);
    s.w.lines!.find((l) => l.id === "een")!.tasks[0]!.text = "Dans in {de balzaal}.";
    admin.deleteCard(s.w, s.w.cards.at(-1)!.code, s.ctx);
    expect(s.w.spots!.find((x) => x.id === "BALZAAL")).toMatchObject({ card: null });
    admin.deleteCard(s.w, s.at("coats"), s.ctx);
    admin.createSet(s.w, s.ctx);
    expect(s.w.cards.some((c) => c.name === "De kapstok")).toBe(false);
    expect(s.w.spots!.some((x) => x.id === "KAPSTOK")).toBe(false);
  });

  test("weg uit een lijn die hem nodig heeft: de opdracht vervalt, en een nieuwe met die naam past weer", () => {
    const s = ball([]);
    const line = s.w.lines!.find((l) => l.id === "een")!;
    admin.giveTask(s.w, "een", "A2", s.p.id, s.ctx);
    expect(meView(s.w, s.p, s.ctx).quests).toHaveLength(1);
    admin.deleteCard(s.w, s.at("bar"), s.ctx);
    expect(meView(s.w, s.p, s.ctx).quests).toHaveLength(0);
    expect(problemsOf(s.w, line).map((p) => p.text)).toContain("“De bar” is weg. Kies een andere plek.");
    admin.savePlace(s.w, { name: "De bar", enabled: true, offers: [] }, s.ctx);
    expect(problemsOf(s.w, line).map((p) => p.text).join()).not.toMatch(/bar/i);
  });

  test("meer dan één ding op een plek, maar gokken niet dubbel", () => {
    const s = ball([knop("gamble"), knop("peek", { cost: 3 }), knop("book"), knop("busy"), knop("chip")]);
    const v = s.view();
    expect(v).toMatchObject({ gamble: { againAt: null }, peek: { cost: 3 }, book: [], lockers: null });
    expect(v.offers.map((o) => o.id)).toEqual(["chip"]);
    expect(() => s.use("gamble")).toThrow(/kan hier niet/);
    s.p.chips = 3;
    actAtPlace(s.w, s.p, s.code, { what: "peek", place: s.at("bar") }, s.ctx);
    expect(s.p.chips).toBe(0);
    expect(() => ball([knop("gamble"), knop("gamble", { id: "nog" })])).toThrow(/maar één keer/);
  });

  test("telt in hoeveel opdrachten een plek zit", () => {
    const s = ball([]);
    const used = (id: string) => admin.view(s.w, s.ctx).spots.find((x) => x.id === id)!.used.map((u) => [u.line, u.count]);
    // A1 noemt de bar in de tekst, A2 laat hem scannen
    expect(used("BAR")).toEqual([["een", 2]]);
    expect(used("KEUKEN")).toEqual([["een", 1]]);
    expect(used("DOOS")).toEqual([["twee", 2]]);
    expect(used("BALZAAL")).toEqual([]);
  });

  test("een wereld van voor 0.21 houdt zijn locaties, eigen tekst en lijnen", () => {
    const ctx = seeded(1);
    const w = emptyWorld();
    admin.importLines(w, story);
    const place = (code: string, action: string, more: object = {}) => ({ code, kind: "place", number: 1, written: true, place: "", content: "hint", name: code, action, enabled: true, ...more });
    const eigen = [knop("chip")];
    Object.assign(w, {
      cards: [place("bar1", "bar"), place("keuken1", "lab", { offers: eigen, story: "Eigen tekst." }), place("boek", "guestbook"), place("zolder", "plain", { offers: [] })],
      spots: [{ id: "BAR", name: "De bar", card: null, action: "bar" }, { id: "KEUKEN", name: "De keuken", card: null, action: "lab" }, { id: "BALKON", name: "Het balkon", card: null, action: "balcony" },
        { id: "TUIN", name: "De tuin", card: null, action: "meeting" }, { id: "DOOS", name: "De doos", card: null }],
    });
    upgrade(w, ctx);
    expect(w.cards.map((c) => [c.code, c.offers!.map((o) => o.get), !!c.story])).toEqual([["bar1", ["hint", "peek"], true], ["keuken1", ["chip"], true], ["boek", ["book"], true], ["zolder", [], false]]);
    expect(w.cards[1]!.story).toBe("Eigen tekst.");
    // Het balkon kwam nergens voor; de tuin wel
    expect(w.spots!.map((x) => [x.id, x.card])).toEqual([["BAR", "bar1"], ["KEUKEN", "keuken1"], ["TUIN", null], ["DOOS", null], ["BOEK", "boek"], ["ZOLDER", "zolder"]]);
    const after = JSON.stringify(w);
    expect(JSON.stringify(upgrade(w, ctx))).toBe(after);
    expect(after).not.toContain('"action"');
  });

  test("vreemde invoer: hooguit tien dingen, en geen rare getallen", () => {
    const s = ball([knop("onzin", { cost: -4, wait: 1.5 })]);
    expect(s.w.cards.at(-1)!.offers).toEqual([{ id: "onzin", get: "hint", arg: "", label: "", cost: 0, wait: 0 }]);
    expect(() => ball(Array.from({ length: 11 }, (_, i) => knop("hint", { id: `h${i}` })))).toThrow(/hooguit 10/);
    expect(() => ball([knop("hint"), knop("hint")])).toThrow(/dezelfde code/);
  });
});

describe("verhaal uit beheer", () => {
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
    admin.setTexts(w, { quiet: " banaan \n\n peer ", title: "Hoi", onzin: "x" });
    admin.newGame(w, ctx);
    expect(admin.view(w, ctx).texts).toMatchObject({ quiet: "banaan peer", title: "Hoi" });
    admin.setTexts(w, { quiet: " \n ", title: "" });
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
    return { ...s, code: s.w.cards.find((c) => can(c, "book"))!.code };
  };

  test("een berichtje blijft staan, ook na een nieuw spel", () => {
    const { w, ctx, players, code, gameCard } = start();
    expect(scan(w, players[0]!, code, ctx)).toMatchObject({ kind: "place", book: [] });
    writeInBook(w, players[0]!, code, " Leuk feest.\nDank! ", ctx);
    ctx.now += MIN;
    const { card } = writeInBook(w, players[1]!, code, "Tot snel", ctx);
    if (card.kind !== "place") throw new Error();
    expect(card.book!.map((b) => [b.name, b.text])).toEqual([["Speler 2", "Tot snel"], ["Speler 1", "Leuk feest.\nDank!"]]);
    admin.newGame(w, ctx);
    expect(scan(w, addPlayer(w, gameCard, "Later", ctx), code, ctx)).toMatchObject({ book: card.book });
    expect(() => writeInBook(w, w.game!.players[0]!, code, "  ", ctx)).toThrow(/tekens/);
  });

  test("het is een gewone locatie, en meldt niemand aan of af", () => {
    const { w, ctx, players, code, game } = start();
    scan(w, players[0]!, code, ctx);
    writeInBook(w, players[0]!, code, "Hoi", ctx);
    expect(game.visits).toHaveLength(1);
    expect(w.spots!.some((x) => x.card === code)).toBe(true);
    expect(players[0]!.present).toBe(true);
    expect(() => join(w, code, "Nieuw", ctx)).toThrow(/gamekaart/);
    const lockers = lockersCode(w);
    expect(() => writeInBook(w, players[0]!, lockers, "Hoi", ctx)).toThrow(/geen gastenboek/);
  });
});

