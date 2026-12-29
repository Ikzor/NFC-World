import { describe, expect, test } from "vitest";
import {
  admin, claimCard, emptyWorld, join, meView, nextPing, releasePings, scan, setPresent, upgrade, type Ctx, type Player, type WorldState,
} from "../src/game/engine";
import { answerQuest, dropQuest, MAX_OPEN, problemsOf, spotCard, type Line } from "../src/game/lines";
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
    admin.saveLine(w, { id: "nieuw", name: "Proef", on: true, start: "round", roles: [{ id: "a", name: "Een", pick: "random" }],
      tasks: [{ id: "t", name: "Stap", text: "Hoi {onzin}", begin: { role: "a", kind: "start", minutes: 0 }, goal: "scan", scans: [], raar: 1 }] });
    const line = admin.view(w, ctx).lines.find((l) => l.id === "nieuw")!;
    expect(line.problems.map((p) => p.text)).toEqual(["Kies wat er gescand wordt.", "Het spel weet niet wat {onzin} is."]);
    expect(JSON.stringify(line)).not.toContain("raar");
    expect(() => admin.startLine(w, "nieuw", players[0]!.id, ctx)).toThrow(/Kies wat/);
    expect(() => admin.saveLine(w, { id: "<b>" })).toThrow(/code/);
    expect(() => admin.saveLine(w, null)).toThrow();
  });
});

test("een lopend spel uit 0.17 gaat door, zonder de oude missies en zonder events te verliezen", () => {
  const { w, ctx } = setup(3);
  const old = JSON.parse(JSON.stringify(w)) as WorldState & { game: Record<string, unknown> & { players: Record<string, unknown>[] } };
  for (const k of ["lines", "items", "spots"] as const) delete old[k];
  old.events = [{ id: "e", name: "Eigen event", steps: [] }];
  for (const k of ["scripts", "played", "nextRound"]) delete old.game[k];
  Object.assign(old.game, { wave: 2, hintMinutes: 10, deliveries: {}, missions: [{ id: "m", type: "toast" }], runs: [{ id: "r", steps: [] }] });
  for (const p of old.game.players) for (const k of ["began", "tookPart", "items", "letters", "seenAt"]) delete p[k];
  const next = upgrade(old, ctx);
  expect(next.game!.players.map((p) => meView(next, p, ctx).hasPass)).toEqual([true, true, true]);
  expect([next.game!.runs, next.events, next.lines!.length]).toEqual([[], old.events, 1]);
  expect(JSON.stringify(next.game)).not.toMatch(/missions|hintMinutes/);
  expect(next.cards.map((c) => c.code)).toEqual(w.cards.map((c) => c.code));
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
