import { describe, expect, test } from "vitest";
import {
  admin, claimCard, emptyWorld, join, meView, nextPing, releasePings, scan, setPresent, upgrade, type Ctx, type Player, type WorldState,
} from "../src/game/engine";
import { answerQuest, dropQuest, MAX_OPEN, problemsOf, spotCard, type Line } from "../src/game/lines";
import { layersOf, startersOf } from "../src/game/starts";
import { tellLine } from "../src/game/tell";
import { story } from "./fixture";

const LINES = story.lines;

const MIN = 60_000;
function seeded(seed: number): Ctx {
  let s = seed;
  return {
    now: 1_000_000,
    rand: () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    },
  };
}

/** Een spel met alle plekken; alleen de genoemde lijnen staan aan */
function setup(n: number, on: string[] = [], seed = 1) {
  const ctx = seeded(seed);
  const w = upgrade(emptyWorld(), ctx);
  admin.importLines(w, story);
  admin.createSet(w, ctx);
  admin.addPlaces(w, ctx);
  for (const s of w.spots!) if (!spotCard(w, s)) admin.addProp(w, s.name, s.id, ctx);
  admin.addCards(w, "pass", 40, ctx);
  for (const l of w.lines!) l.on = on.includes(l.id);
  admin.newGame(w, ctx);
  const gameCard = w.cards.find((c) => c.kind === "game")!.code;
  const add = (name: string) => {
    const p = join(w, gameCard, name, ctx);
    claimCard(w, p, w.cards.find((c) => c.kind === "pass" && !w.game!.owners[c.code])!.code);
    return p;
  };
  const players = Array.from({ length: n }, (_, i) => add(`Speler ${i + 1}`));
  const code = (spot: string) => spotCard(w, w.spots!.find((s) => s.id === spot))!.code;
  const pass = (p: Player) => Object.keys(w.game!.owners).find((c) => w.game!.owners[c] === p.id)!;
  const go = (p: Player, spot: string) => scan(w, p, code(spot), ctx);
  const meet = (p: Player, other: Player) => scan(w, p, pass(other), ctx);
  const open = (p: Player) => meView(w, p, ctx).quests;
  const titles = (p: Player) => open(p).map((q) => q.title);
  const quest = (p: Player, title: string) => open(p).find((q) => q.title === title)!;
  const answer = (p: Player, title: string, a: string) => answerQuest(w, p, quest(p, title).id, a, ctx);
  /** Wie heeft deze opdracht nu open staan? */
  const has = (title: string) => players.find((p) => titles(p).includes(title))!;
  const later = (minutes: number) => { ctx.now += minutes * MIN; for (const p of players) p.seenAt = ctx.now; releasePings(w, ctx); };
  const letters = (p: Player) => p.letters.map((l) => l.text).join("\n");
  return { w, ctx, players, add, code, pass, go, meet, open, titles, quest, answer, has, later, letters, game: w.game! };
}

test("de lijnen en de beginlijn kloppen", () => {
  const { w } = setup(2);
  expect(w.lines!.map((l) => [l.id, problemsOf(w, l)])).toEqual([["toost", []], ["een", []], ["twee", []]]);
});

describe("één lijn van begin tot eind", () => {
  const start = () => {
    const s = setup(3, ["een"]);
    const a = s.players[0]!;
    admin.startLine(s.w, "een", a.id, s.ctx);
    const run = s.game.runs[0]!;
    return { ...s, a, b: s.players.find((p) => p.id === run.people.b)! };
  };
  test("scannen, verborgen spullen, vervolg, sluiten en kiezen", () => {
    const { w, ctx, a, b, players, quest, meet, go, titles, answer, letters } = start();
    expect(quest(a, "Opdracht A1").text).toBe(`Vind ${b.name}. De bar is dicht.`);
    meet(a, b);
    expect(titles(a)).toEqual(["Opdracht A2"]);
    expect([b.items, meView(w, b, ctx).items]).toEqual([["veer"], []]);
    go(a, "KEUKEN");
    expect(titles(b)).toEqual([]);
    go(b, "KEUKEN");
    go(b, "KEUKEN");
    expect([titles(a), titles(b), b.items]).toEqual([[], ["Opdracht A4"], ["steen"]]);
    answer(b, "Opdracht A4", "o2");
    for (const p of players) expect(letters(p)).toContain("Rechts dus.");
  });
  test("te laat is mislukt", () => {
    const { w, ctx, a, b, later, letters } = start();
    expect(nextPing(w, ctx.now)).toBe(ctx.now + 10 * MIN);
    later(10);
    expect(meView(w, a, ctx).past).toMatchObject([{ status: "failed" }]);
    expect(letters(b)).toContain(a.codename);
  });
});

test("begint bij een kaartje; pogingen, een vinder en een keuze door te scannen", () => {
  const { w, ctx, players, go, meet, open, answer, titles, game } = setup(4, ["twee"]);
  const a = players[0]!;
  go(a, "DOOS");
  const b = players.find((p) => p.id === game.runs[0]!.people.b)!;
  const [c, d] = players.filter((p) => p !== a && p !== b) as [Player, Player];
  go(d, "DOOS");
  expect(titles(d)).toEqual(["Opdracht B4"]);
  dropQuest(w, d, open(d)[0]!.id, ctx);
  expect(open(a)).toMatchObject([{ clock: true, left: 2, ask: { kind: "typed", digits: true } }]);
  expect(answer(a, "Opdracht B1", "7")).toBe("Dat klopt niet. Nog 1 poging.");
  answer(a, "Opdracht B1", " 42 ");
  expect(open(a)[0]!.ask).toEqual({ kind: "scan", spot: null, own: false });
  meet(a, c);
  expect([titles(a), c.chips]).toEqual([[], 3]);
});

describe("uitdelen", () => {
  test("bij binnenkomst één lijn, zodra er iemand is om mee te spelen", () => {
    const { titles, players, add, ctx, w } = setup(1, ["toost"]);
    releasePings(w, ctx);
    expect(titles(players[0]!)).toEqual([]);
    const two = add("Twee");
    releasePings(w, ctx);
    expect([titles(players[0]!), titles(two)]).toEqual([["Breng een toost uit"], ["Breng een toost uit"]]);
  });
  test("op vaste tijden, nooit te veel, en niet aan wie weg is", () => {
    const { w, ctx, players, open, later } = setup(6, ["een"]);
    setPresent(w, players[0]!, false, ctx);
    admin.setEvery(w, 15, ctx);
    for (let i = 0; i < 12; i++) {
      later(15);
      for (const p of players) expect(open(p).length).toBeLessThanOrEqual(MAX_OPEN + 1);
      expect(open(players[0]!)).toEqual([]);
    }
    expect(w.game!.runs.length).toBeGreaterThan(1);
    for (const p of players) p.seenAt = 0;
    expect(w.game!.nextRound! - ctx.now).toBeLessThanOrEqual(15 * MIN);
  });
});

describe("beheer", () => {
  test("een lijn aanpassen breekt niet wat al loopt", () => {
    const { w, ctx, players, titles, meet, game } = setup(2, ["een"]);
    admin.startLine(w, "een", players[0]!.id, ctx);
    const changed = structuredClone(w.lines!.find((l) => l.id === "een")!);
    changed.tasks = [{ ...changed.tasks[0]!, name: "Anders", then: {} }];
    admin.saveLine(w, changed);
    meet(players[0]!, players[1]!);
    expect(titles(players[0]!)).toEqual(["Opdracht A2"]);
    admin.stopRun(w, game.runs[0]!.id);
    expect(titles(players[0]!)).toEqual([]);
  });

  test("elke opdracht is los te geven, en te laten lukken of mislukken", () => {
    const { w, ctx, players, open, game, later } = setup(4);
    for (const l of LINES) for (const t of l.tasks) for (const key of ["done", "failed"]) {
      admin.giveTask(w, l.id, t.id, players[0]!.id, ctx);
      expect(open(players[0]!).map((q) => q.title)).toContain(t.name);
      const id = game.runs.at(-1)!.quests[0]!.id;
      const choice = (t.scans.length > 1 ? t.scans : t.options)[0]?.id;
      if (t.goal !== "read") admin.forceQuest(w, id, key === "done" ? choice ?? key : key, ctx);
      later(60);
    }
  });

  test("een bestand inladen vervangt alleen wat erin staat, en een kapot bestand verandert niets", () => {
    const { w } = setup(2);
    admin.saveLine(w, { ...LINES[0]!, id: "eigen", name: "Van mij" });
    admin.importLines(w, { lines: [{ ...LINES[0]!, name: "Nieuwer" }] });
    expect(w.lines!.map((l) => l.name)).toEqual(["De toost", "Nieuwer", "Lijn twee", "Van mij"]);
    const before = JSON.stringify(w);
    for (const bad of [null, {}, { lines: [] }, { items: [{ id: "x", name: "" }], lines: LINES }]) expect(() => admin.importLines(w, bad)).toThrow();
    expect(JSON.stringify(w)).toBe(before);
  });

  test("half af bewaren mag, starten niet, en de lijst zegt wat er mist", () => {
    const { w, ctx, players } = setup(2);
    admin.saveLine(w, { id: "nieuw", name: "Proef", on: true, roles: [{ id: "a", name: "Een", pick: "random" }],
      tasks: [{ id: "t", name: "Stap", text: "Hoi {onzin}", begin: { role: "a", kind: "start", minutes: 0 }, goal: "scan", scans: [], raar: 1 }] });
    const line = admin.view(w, ctx).lines.find((l) => l.id === "nieuw")!;
    expect(line.problems.map((p) => p.text)).toEqual(["Kies wat er gescand wordt.", "Het spel weet niet wat {onzin} is."]);
    expect(JSON.stringify(line)).not.toContain("raar");
    expect(() => admin.startLine(w, "nieuw", players[0]!.id, ctx)).toThrow(/Kies wat/);
    expect(() => admin.saveLine(w, { id: "<b>" })).toThrow(/code/);
    expect(() => admin.saveLine(w, null)).toThrow();
  });
});

test("een spel uit 0.17 vervalt; kaartjes, verhaal, gastenboek en events blijven", () => {
  const { w, ctx } = setup(3);
  const old = JSON.parse(JSON.stringify(w)) as WorldState & { game: Record<string, unknown> };
  for (const k of ["lines", "items", "spots"] as const) delete old[k];
  for (const k of ["scripts", "played", "nextRound"]) delete old.game[k];
  const kept = { events: [{ id: "e" }], texts: { title: "Van mij" }, book: [{ at: 1, name: "Iemand", text: "Hoi" }] };
  const next = upgrade(Object.assign(old, structuredClone(kept)), ctx);
  expect(next).toMatchObject({ game: null, ...kept });
  expect(next.lines).toHaveLength(1);
  expect(next.cards).toEqual(w.cards);
  // Een spel van nu blijft gewoon staan
  expect(upgrade(w, ctx).game!.players).toHaveLength(3);
});

test.each([[2, 25], [3, 25], [5, 20], [12, 8], [40, 3]])("%i spelers, %i avonden, iedereen doet maar wat: alles blijft kloppen", (n, evenings) => {
  for (let seed = 1; seed <= evenings; seed++) {
    const s = setup(n, LINES.map((l) => l.id), seed);
    const { w, ctx, players, game } = s;
    admin.setEvery(w, 15, ctx);
    const any = <T>(list: T[]): T => list[Math.floor(ctx.rand() * list.length)]!;
    for (let step = 0; step < 150; step++) {
      s.later(2);
      const p = any(players);
      if (!p.present) { setPresent(w, p, true, ctx); continue; }
      const q = any(s.open(p));
      const what = ctx.rand();
      if (what < 0.02) setPresent(w, p, false, ctx);
      else if (q && q.ask.kind === "read") dropQuest(w, p, q.id, ctx);
      else if (q && what < 0.1) dropQuest(w, p, q.id, ctx);
      else if (q?.ask.kind === "choice") answerQuest(w, p, q.id, any(q.ask.options).id, ctx);
      else if (q?.ask.kind === "typed") answerQuest(w, p, q.id, any(["42", "fout"]), ctx);
      else if (q?.ask.kind === "who" && q.ask.people.length > 0) answerQuest(w, p, q.id, any(q.ask.people).id, ctx);
      else scan(w, p, any(w.cards.filter((c) => c.kind !== "game" && c.kind !== "door")).code, ctx);
      for (const o of s.open(p)) {
        expect(o.text).not.toMatch(/[{}]/);
        if (o.ask.kind === "who") expect(o.ask.people.some((x) => x.id === p.id)).toBe(false);
      }
    }
    for (const run of game.runs) {
      // Niemand speelt twee rollen in dezelfde lijn, behalve als vinder
      const line = game.scripts[run.script] as Line;
      const cast = line.roles.filter((r) => r.pick !== "finder").flatMap((r) => run.people[r.id] ?? []);
      expect(new Set(cast).size).toBe(cast.length);
    }
    expect(JSON.stringify(w).length).toBeLessThan(1_500_000);
  }
});

describe("starts, teams en stories", () => {
  /** Een lijn met één rol en één keuze; o1 en failed leiden naar wat je meegeeft */
  const simple = (id: string, then: Line["tasks"][number]["then"] = {}, roles: Line["roles"] = [{ id: "a", name: "Een", pick: "random" }]): Line => ({
    id, rev: 0, name: `Lijn ${id}`, on: true, repeat: true, roles,
    tasks: [{ id: "t", name: `Keuze ${id}`, text: "Kies.", begin: { role: "a", kind: "start", minutes: 0, spot: "", item: "" }, gives: "", goal: "answer", scans: [], needs: [], ask: "choice", question: "Wat?",
      options: [{ id: "o1", text: "Dit" }, { id: "o2", text: "Dat" }], right: "", minutes: null, tries: null, clock: false, then }],
  });
  const start = (arg: string, conds: object[] = []) => ({ id: `s${arg}`, get: "line", arg, auto: true, if: conds });
  function world(n: number, ...lines: Line[]) {
    const s = setup(n);
    admin.saveTeam(s.w, { id: "rood", name: "Rood" });
    admin.saveTeam(s.w, { id: "blauw", name: "Blauw" });
    for (const l of lines) admin.saveLine(s.w, l);
    return s;
  }

  test("een oud bestand: de starts staan daarna bij binnenkomst, vaste tijden en de kaart", () => {
    const { w, code } = setup(2);
    expect(JSON.stringify(w.lines)).not.toMatch(/"start":"(round|scan|join)"/);
    expect(w.fixed!.join.map((o) => o.arg)).toEqual(["toost"]);
    expect(w.fixed!.round.map((o) => o.arg)).toEqual(["een"]);
    expect(startersOf(w, "twee")).toEqual([{ from: code("DOOS"), name: "De doos", kind: "place" }]);
    // Nog eens inladen maakt niets dubbel
    admin.importLines(w, story);
    expect(startersOf(w, "twee")).toHaveLength(1);
  });

  test("één antwoordknop is genoeg, ook zonder vraag", () => {
    const line = simple("knop", { done: [{ role: "a", do: "chip", arg: "" }] });
    const task = line.tasks[0]!;
    Object.assign(task, { question: "", options: [{ id: "o1", text: "Ik ben er" }] });
    const { w, ctx, add } = world(2, line);
    expect(problemsOf(w, w.lines!.find((l) => l.id === "knop")!)).toEqual([]);
    expect(tellLine(line, { items: [], spots: [] }).join(" ")).toMatch(/Tikken op “Ik ben er”.*Daarna\? Een krijgt een fiche/);
    const p = add("Kim");
    admin.startLine(w, "knop", p.id, ctx);
    const q = meView(w, p, ctx).quests.find((x) => x.title === "Keuze knop")!;
    const { chips } = p;
    answerQuest(w, p, q.id, "o1", ctx);
    expect(p.chips).toBe(chips + 1);
    task.options[0]!.text = "";
    expect(problemsOf(w, line).map((x) => x.text)).toEqual(["Vul elke keuze in, of haal hem weg."]);
  });

  test("een wereld uit 0.21 houdt al zijn lijnen en starts", () => {
    const { w, ctx, code } = setup(2);
    const old = JSON.parse(JSON.stringify(w));
    delete old.fixed;
    for (const c of old.cards) c.offers = c.offers?.filter((o: { auto?: boolean }) => !o.auto);
    for (const [id, how, spot] of [["toost", "join", ""], ["een", "round", ""], ["twee", "scan", "DOOS"]]) Object.assign(old.lines.find((l: Line) => l.id === id), { start: how, spot });
    const now = upgrade(old, ctx);
    expect(now.lines).toEqual(w.lines);
    expect(now.fixed).toEqual(w.fixed);
    expect(startersOf(now, "twee").map((s) => s.from)).toEqual([code("DOOS")]);
  });

  test("een keuze zet je in een team en start een lijn uit een ander verhaal", () => {
    const { w, ctx, players: [p, q], titles, answer, later } = world(2,
      simple("na"), simple("kies", { o1: [{ role: "me", do: "team", arg: "rood" }, { role: "me", do: "line", arg: "na" }] }));
    admin.startLine(w, "kies", p!.id, ctx);
    answer(p!, "Keuze kies", "o1");
    expect(p!.team).toBe("rood");
    expect(meView(w, p!, ctx).team).toEqual({ name: "Rood", text: "" });
    expect(titles(p!)).toEqual(["Keuze na"]);
    expect(q!.team).toBeUndefined();
    later(1);
    expect(p!.finished).toEqual(["kies"]);
    expect(startersOf(w, "na")).toEqual([{ from: "kies", name: "Lijn kies", kind: "line" }]);
  });

  test("kan de volgende lijn nog niet, dan begint hij zodra er genoeg spelers zijn", () => {
    const { w, ctx, players: [p], titles, answer, add, later } = world(1,
      simple("na", {}, [{ id: "a", name: "Een", pick: "random" }, { id: "b", name: "Twee", pick: "random" }]), simple("kies", { done: [{ role: "a", do: "line", arg: "na" }] }));
    admin.startLine(w, "kies", p!.id, ctx);
    answer(p!, "Keuze kies", "o2");
    expect(titles(p!)).toEqual([]);
    add("Erbij");
    later(1);
    expect(titles(p!)).toEqual(["Keuze na"]);
    expect(p!.waiting).toEqual([]);
  });

  test("een ID-kaart start een lijn bij een ander team, en de ander speelt mee", () => {
    const { w, players: [p, q, r], meet, titles, game } = world(3, simple("duel", {}, [{ id: "a", name: "Een", pick: "random" }, { id: "b", name: "Ander", pick: "scan" }]));
    admin.saveStarts(w, "pass", [start("duel", [{ is: "otherTeam", arg: "" }])]);
    meet(p!, q!);
    expect(titles(p!)).toEqual([]);
    admin.setTeam(w, p!.id, "rood");
    admin.setTeam(w, q!.id, "rood");
    meet(p!, q!);
    expect(titles(p!)).toEqual([]);
    admin.setTeam(w, r!.id, "blauw");
    meet(p!, r!);
    expect(titles(p!)).toEqual(["Keuze duel"]);
    expect(game.runs.at(-1)!.people).toEqual({ a: p!.id, b: r!.id });
    // Een lijn doe je één keer
    meet(p!, r!);
    expect(titles(p!)).toEqual(["Keuze duel"]);
  });

  test("een ID-kaart met spullen van jou of de ander, en een lijn die klaar moet zijn", () => {
    const { w, ctx, players: [p, q], meet, titles, answer, later } = world(2, simple("x"), simple("y"));
    admin.saveStarts(w, "pass", [start("x", [{ is: "otherItem", arg: "veer" }]), start("y", [{ is: "item", arg: "steen" }, { is: "done", arg: "x" }])]);
    admin.setItem(w, p!.id, "steen", true, ctx);
    meet(p!, q!);
    expect(titles(p!)).toEqual([]);
    admin.setItem(w, q!.id, "veer", true, ctx);
    meet(p!, q!);
    expect(titles(p!)).toEqual(["Keuze x"]);
    answer(p!, "Keuze x", "o1");
    later(1);
    meet(p!, q!);
    expect(titles(p!)).toEqual(["Keuze y"]);
    expect(admin.view(w, ctx).game!.players[0]!.finished).toEqual(["x"]);
  });

  test("een kaart die weg is en terugkomt, start dezelfde lijn weer", () => {
    const { w, ctx, code } = setup(2);
    admin.deleteCard(w, code("DOOS"), ctx);
    expect(startersOf(w, "twee").map((s) => s.from)).toEqual(["DOOS"]);
    admin.addProp(w, "De doos", "DOOS", ctx);
    expect(startersOf(w, "twee").map((s) => s.from)).toEqual([code("DOOS")]);
    admin.setSpot(w, "DOOS", code("BAR"));
    expect(startersOf(w, "twee").map((s) => s.from)).toEqual([code("BAR")]);
    admin.setStarts(w, "twee", ["round", "BAR"]);
    expect(startersOf(w, "twee").map((s) => s.from)).toEqual(["round", code("BAR")]);
  });

  test("een lijn zit in twee stories; weghalen ruimt alles op", () => {
    const { w, ctx } = world(2, simple("c"), simple("b", { o1: [{ role: "a", do: "line", arg: "c" }] }), simple("a", { o1: [{ role: "a", do: "line", arg: "b" }], o2: [{ role: "a", do: "line", arg: "c" }] }));
    admin.saveStory(w, { id: "s1", name: "Film", lines: ["c", "b", "a", "bestaat-niet"] });
    admin.saveStory(w, { id: "s2", name: "Vervolg", lines: ["c"] });
    expect(layersOf({ ...w }, w.stories![0]!.lines)).toEqual([["a"], ["b"], ["c"]]);
    admin.saveStarts(w, "round", [start("c")]);
    admin.deleteLine(w, "c");
    expect(w.stories!.map((s) => s.lines)).toEqual([["b", "a"], []]);
    expect(w.fixed!.round).toEqual([]);
    expect(admin.view(w, ctx).lines.find((l) => l.id === "b")!.problems.map((p) => p.text)).toEqual(["Kies bij het vervolg een lijn."]);
    expect(() => admin.deleteTeam(w, "rood")).not.toThrow();
  });

  test("lijnen die in een kringetje lopen, breken het overzicht niet", () => {
    const { w } = world(2, simple("a"), simple("b"));
    admin.saveLine(w, simple("a", { o1: [{ role: "a", do: "line", arg: "b" }] }));
    admin.saveLine(w, simple("b", { o1: [{ role: "a", do: "line", arg: "a" }] }));
    expect(layersOf(w, ["a", "b"]).flat().sort()).toEqual(["a", "b"]);
  });

  test("een knop op een locatie kan een voorwaarde hebben", () => {
    const { w, ctx, players: [p], go } = world(2);
    const bar = w.cards.find((c) => c.name === "De bar")!;
    admin.savePlace(w, { ...bar, offers: [{ id: "kies", get: "team", arg: "rood", if: [{ is: "notTeam", arg: "rood" }] }] }, ctx);
    const seen = () => (go(p!, "BAR") as unknown as { offers: { id: string }[] }).offers.map((o) => o.id);
    expect(seen()).toEqual(["kies"]);
    admin.setTeam(w, p!.id, "rood");
    expect(seen()).toEqual([]);
    expect(() => admin.deleteTeam(w, "rood")).toThrow(/De bar/);
  });

  test("een gebeurtenis: stil, door een opdracht, en daarna loopt het anders", () => {
    const { w, ctx, players: [p, q], go, titles, answer } = world(2, simple("na"),
      simple("bom", { failed: [{ role: "me", do: "event", arg: "boem" }], o1: [{ role: "me", do: "note", arg: "Rustig.", if: [{ is: "noEvent", arg: "boem" }] }, { role: "me", do: "note", arg: "Rook.", if: [{ is: "event", arg: "boem" }] }] }));
    expect(w.lines!.find((l) => l.id === "bom")!.tasks[0]!.then.o1![0]!.if).toEqual([{ is: "noEvent", arg: "boem" }]);
    expect(problemsOf(w, w.lines!.find((l) => l.id === "bom")!)).toEqual([{ task: "t", text: "Kies bij het vervolg een gebeurtenis.", times: 3 }]);
    admin.saveEvent(w, { id: "boem", name: "De bom", time: "", then: [] }, ctx.now);
    const bar = w.cards.find((c) => c.name === "De bar")!;
    admin.savePlace(w, { ...bar, offers: [{ ...start("na", [{ is: "event", arg: "boem" }]) }] }, ctx);
    go(q!, "BAR");
    expect(titles(q!)).toEqual([]);
    admin.startLine(w, "bom", q!.id, ctx);
    answer(q!, "Keuze bom", "o1");
    expect(q!.notes).toEqual(["Rustig."]);
    admin.startLine(w, "bom", p!.id, ctx);
    admin.forceQuest(w, w.game!.runs.at(-1)!.quests[0]!.id, "failed", ctx);
    expect(w.game!.happened).toEqual({ boem: ctx.now });
    // Stil: niemand krijgt bericht
    expect([...p!.letters, ...q!.letters].map((l) => l.text)).toEqual(["Rustig."]);
    go(q!, "BAR");
    expect(titles(q!)).toEqual(["Keuze na"]);
    expect(() => admin.deleteEvent(w, "boem")).toThrow(/gebruikt/);
    admin.newGame(w, ctx);
    expect(admin.view(w, ctx).happenings[0]!.happenedAt).toBeNull();
  });

  test("een gebeurtenis met een bericht aan één team, spullen voor iedereen en iets voor wie hem aanzet", () => {
    const { w, ctx, players: [p, q, r] } = world(3);
    admin.setTeam(w, p!.id, "rood");
    admin.saveEvent(w, { id: "boem", name: "De bom", then: [{ who: "team:rood", do: "note", arg: "Boem." }, { who: "*", do: "give", arg: "steen" }, { who: "me", do: "team", arg: "blauw" }, { who: "*", do: "note", arg: "" }] }, ctx.now);
    const chips = [p, q, r].map((x) => x!.notes.length);
    admin.setEvent(w, "boem", true, q!.id, ctx);
    admin.setEvent(w, "boem", true, q!.id, ctx);
    expect([p, q, r].map((x) => x!.notes)).toEqual([["Boem."], [], []]);
    expect([p, q, r].map((x) => x!.items)).toEqual([["steen"], ["steen"], ["steen"]]);
    expect([p, q, r].map((x) => x!.team)).toEqual(["rood", "blauw", undefined]);
    expect(chips).toEqual([0, 0, 0]);
    admin.setEvent(w, "boem", false, null, ctx);
    expect(w.game!.happened).toEqual({});
    expect(() => admin.deleteTeam(w, "blauw")).toThrow(/De bom/);
  });

  test("een gebeurtenis op een vaste tijd komt één keer, en wekt de server", () => {
    const { w, ctx } = world(1);
    ctx.now = Date.UTC(2026, 11, 30, 20, 30, 20);
    admin.newGame(w, ctx);
    w.game!.nextRound = null;
    admin.saveEvent(w, { id: "boem", name: "De bom", time: "22:00", zone: "Europe/Amsterdam", then: [] }, ctx.now);
    const at = Date.UTC(2026, 11, 30, 21, 0);
    expect(nextPing(w, ctx.now)).toBe(at);
    ctx.now = at - 1;
    releasePings(w, ctx);
    expect(w.game!.happened).toBeUndefined();
    ctx.now = at;
    releasePings(w, ctx);
    expect(w.game!.happened).toEqual({ boem: at });
    admin.setEvent(w, "boem", false, null, ctx);
    expect(w.game!.happened).toEqual({});
    expect(nextPing(w, ctx.now)).toBe(at + 24 * 60 * MIN);
    // Een onzinnige tijd of tijdzone breekt niets
    admin.saveEvent(w, { id: "raar", name: "Raar", time: "99:99", zone: "Nergens/Hier", then: [] }, ctx.now);
    expect(admin.view(w, ctx).happenings[1]).toMatchObject({ time: "", at: null });
    admin.saveEvent(w, { id: "raar", name: "Raar", time: "23:00", zone: "Nergens/Hier", then: [] }, ctx.now);
    expect(() => admin.view(w, ctx)).not.toThrow();
  });

  test("een team met een afkorting en een uitleg; alleen het eigen team leest die", () => {
    const { w, ctx, players: [p, q] } = world(2);
    admin.saveTeam(w, { id: "rood", name: "R.O.O.D.", text: "Raad van Onhandige Ondercover Diensten." });
    admin.saveEvent(w, { id: "boem", name: "De bom", then: [{ who: "me", do: "team", arg: "rood" }] }, ctx.now);
    admin.setEvent(w, "boem", true, p!.id, ctx);
    expect(p!.letters[0]!.text).toBe("Je hoort nu bij: R.O.O.D.");
    expect(meView(w, p!, ctx).team).toEqual({ name: "R.O.O.D.", text: "Raad van Onhandige Ondercover Diensten." });
    expect(JSON.stringify(meView(w, q!, ctx))).not.toContain("Onhandige");
  });

  /** Opdrachten voor één speler; then verwijst naar elkaar */
  const loop = (...tasks: Partial<Line["tasks"][number]>[]): Line => {
    const base = simple("rond");
    return { ...base, tasks: tasks.map((t) => ({ ...base.tasks[0]!, begin: null, name: `Stap ${t.id}`, ...t })) };
  };
  const begin = { role: "a", kind: "start" as const, minutes: 0, spot: "", item: "" };
  const to = (arg: string) => ({ role: "a", do: "start" as const, arg });
  const typed = { ask: "typed" as const, right: "ja", tries: 1, options: [] };

  test("fout is terug naar een eerdere opdracht, zo vaak als nodig, en zonder dubbele spullen", () => {
    const { w, ctx, players: [p], titles, answer, game } = world(1, loop(
      { id: "hint", begin, gives: "steen", then: { done: [to("vraag"), to("los")] } }, { id: "vraag", ...typed, then: { failed: [to("hint")], done: [to("eind")] } },
      { id: "los", goal: "read" }, { id: "eind", goal: "read" }));
    admin.startLine(w, "rond", p!.id, ctx);
    for (let i = 0; i < 6; i++) {
      answer(p!, "Stap hint", "o1");
      expect(titles(p!).sort()).toEqual(["Stap los", "Stap vraag"]);
      answer(p!, "Stap vraag", "nee");
      expect(titles(p!).sort()).toEqual(["Stap hint", "Stap los"]);
    }
    expect(p!.items).toEqual(["steen"]);
    expect(game.runs.at(-1)!.quests).toHaveLength(3);
    answer(p!, "Stap hint", "o1");
    answer(p!, "Stap vraag", "ja");
    expect(titles(p!)).toContain("Stap eind");
  });

  test("weggooien brengt je niet terug bij wat je al had", () => {
    const { w, ctx, players: [p], open, answer } = world(1, loop({ id: "a", begin, then: { done: [to("b")] } }, { id: "b", then: { failed: [to("a")] } }));
    admin.startLine(w, "rond", p!.id, ctx);
    answer(p!, "Stap a", "o1");
    dropQuest(w, p!, open(p!)[0]!.id, ctx);
    expect(open(p!)).toEqual([]);
  });

  test("een kring van alleen lezen stopt meteen, en een van te laat na drie keer", () => {
    const { w, ctx, players: [p, q], open, later, game } = world(2,
      loop({ id: "a", begin, goal: "read", then: { done: [{ role: "*", do: "start", arg: "b" }] } }, { id: "b", goal: "read", then: { done: [{ role: "*", do: "start", arg: "a" }] } }),
      { ...loop({ id: "t", begin, minutes: 5, then: { failed: [to("u")] } }, { id: "u", goal: "read", then: { done: [to("t")] } }), id: "tijd" });
    admin.startLine(w, "rond", p!.id, ctx);
    expect(open(p!)).toHaveLength(2);
    expect(open(q!)).toHaveLength(2);
    admin.startLine(w, "tijd", p!.id, ctx);
    let times = 0;
    for (let i = 0; i < 20; i++) { if (game.runs.at(-1)!.quests.some((x) => x.task === "t" && x.state === "open")) times++; later(6); }
    expect(times).toBe(3);
  });

  test("twee wegen naar dezelfde opdracht geven hem nog steeds één keer", () => {
    const { w, ctx, players: [p], titles, answer } = world(1, loop({ id: "a", begin, then: { done: [to("c")] } }, { id: "b", begin, then: { done: [to("c")] } }, { id: "c" }));
    admin.startLine(w, "rond", p!.id, ctx);
    answer(p!, "Stap a", "o1");
    answer(p!, "Stap c", "o1");
    answer(p!, "Stap b", "o1");
    expect(titles(p!)).toEqual([]);
  });

  test("terug naar iemand scannen: dezelfde ander mag weer", () => {
    const line = loop({ id: "scan", begin, goal: "scan", scans: [{ id: "s", by: "", what: "any:b" }], then: { done: [to("vraag")] } }, { id: "vraag", ...typed, then: { failed: [to("scan")] } });
    line.roles.push({ id: "b", name: "Ander", pick: "scan" });
    const { w, ctx, players: [p, q], titles, answer, meet } = world(2, line);
    admin.startLine(w, "rond", p!.id, ctx);
    meet(p!, q!);
    answer(p!, "Stap vraag", "nee");
    expect(titles(p!)).toEqual(["Stap scan"]);
    meet(p!, q!);
    expect(titles(p!)).toEqual(["Stap vraag"]);
  });
});

test("Spullen houden hun plaatje bij een ouder bestand, en dubbele tellen op", () => {
  const w = upgrade(emptyWorld(), seeded(1));
  admin.importLines(w, story);
  admin.saveItem(w, { id: "steen", name: "De steen", text: "Grijs.", icon: "👨‍👩‍👧💼", use: "Gooien.", steal: true });
  admin.importLines(w, story);
  expect(w.items!.find((i) => i.id === "steen")).toMatchObject({ icon: "👨‍👩‍👧", use: "Gooien.", steal: true });
  admin.saveItem(w, { id: "steen", name: "De steen", icon: "", use: "", steal: false });
  expect(w.items!.find((i) => i.id === "steen")).toEqual({ id: "steen", name: "De steen", text: "", hidden: false });
  const s = setup(2);
  const p = s.add("Kim");
  Object.assign(p, { items: ["steen", "veer", "steen"], picklocks: 2 });
  expect(meView(s.w, p, s.ctx).items.map((i) => [i.name, i.count])).toEqual([["De steen", 2], ["Loper", 2]]);
});
