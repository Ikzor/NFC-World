import { describe, expect, test } from "vitest";
import { admin, emptyWorld, join, meView, nextPing, releasePings, scan, setPresent, takePushes, subscribePush, upgrade, type Ctx, type Player, type WorldState } from "../src/game/engine";
import { dropTask, reportSeen, type EventStep } from "../src/game/events";

const MIN = 60_000;
/** Een set met genoeg passen voor n spelers */
function createSet(w: WorldState, n: number, ctx: Ctx) {
  admin.createSet(w, ctx);
  const passes = w.cards.filter((c) => c.kind === "pass");
  if (passes.length < n) admin.addCards(w, "pass", n - passes.length, ctx);
  else for (const c of passes.slice(n)) admin.deleteCard(w, c.code);
}

function setup(n = 2, seed = 1) {
  let s = seed;
  const ctx: Ctx = { now: 1_000_000, rand: () => { s = (s * 48271) % 2147483647; return s / 2147483647; } };
  const w = emptyWorld();
  createSet(w, Math.max(2, n), ctx);
  admin.addPlaces(w, ctx);
  admin.newGame(w, 10, ctx);
  const door = w.cards.find((c) => c.kind === "game")!.code;
  const players = Array.from({ length: n }, (_, i) => join(w, door, `Speler ${i + 1}`, ctx));
  return { w, ctx, players };
}
const step = (role: number, kind: EventStep["kind"], extra: Partial<EventStep> = {}): EventStep =>
  ({ role, kind, start: "time", wait: 0, place: kind === "note" ? "" : "?1", minutes: 5, text: "Ga naar {plek}.", ...extra });
function start(s: ReturnType<typeof setup>, steps: EventStep[]) {
  admin.saveEvent(s.w, null, "Proef", steps, s.ctx);
  admin.startEvent(s.w, s.w.events!.at(-1)!.id, s.ctx);
  const run = s.w.game!.runs.at(-1)!;
  const who = (role: number) => s.players.find((p) => p.id === run.people[(role - 1) % run.people.length])!;
  return { run, who };
}
const tasks = (w: WorldState, p: Player, ctx: Ctx) => meView(w, p, ctx).tasks;
const later = (s: ReturnType<typeof setup>, minutes: number) => { s.ctx.now += minutes * MIN; releasePings(s.w, s.ctx); };

describe("events", () => {
  test("met 2 spelers: de een let op, een minuut later levert de ander af", () => {
    const s = setup();
    const { run, who } = start(s, [step(1, "watch", { minutes: 7 }), step(2, "go", { wait: 1 })]);
    const [a, b] = [who(1), who(2)];
    expect(a.id).not.toBe(b.id);
    expect(tasks(s.w, a, s.ctx)).toMatchObject([{ kind: "watch", people: [{ id: b.id }] }]);
    expect(tasks(s.w, b, s.ctx)).toEqual([]);
    expect(nextPing(s.w, s.ctx.now)).toBe(s.ctx.now + MIN);
    later(s, 1);
    const [task] = tasks(s.w, b, s.ctx);
    expect(task!.text).toBe(`Ga naar ${task!.place}.`);
    const card = scan(s.w, b, run.steps[1]!.place, s.ctx);
    expect(card.kind === "place" && card.notices[0]).toMatch(/^Opdracht gelukt\./);
    expect(tasks(s.w, b, s.ctx)).toEqual([]);
    expect(task!.text).not.toMatch(/naar (De|Het) /);
    expect(reportSeen(s.w, a, run.steps[0]!.id, b.id, s.ctx)).toMatch(/^Dat klopt\./);
    expect(b.log[0]!.text).toMatch(/Je bent gezien/);
    expect(nextPing(s.w, s.ctx.now)).toBeNull();
  });
  test("ongezien afleveren geeft een extra fiche, ook als er niets wordt doorgegeven", () => {
    const s = setup(3);
    const { run, who } = start(s, [step(1, "watch"), step(2, "go")]);
    scan(s.w, who(2), run.steps[1]!.place, s.ctx);
    const chips = who(2).chips;
    const other = s.players.find((p) => p !== who(1) && p !== who(2))!;
    expect(reportSeen(s.w, who(1), run.steps[0]!.id, other.id, s.ctx)).toMatch(/klopt niet/);
    expect(who(2).chips).toBe(chips + 1);
    expect(() => reportSeen(s.w, who(1), run.steps[0]!.id, who(2).id, s.ctx)).toThrow(/al klaar/);

    const t = start(s, [step(1, "watch"), step(2, "go")]);
    scan(s.w, t.who(2), t.run.steps[1]!.place, s.ctx);
    const before = t.who(2).chips;
    later(s, 11);
    expect(t.run.steps[0]!.state).toBe("failed");
    expect(t.who(2).chips).toBe(before + 1);
  });
  test("niemand doorgeven kan pas na afloop, en wie te laat komt telt niet", () => {
    const s = setup();
    const { run, who } = start(s, [step(1, "watch"), step(2, "go")]);
    expect(() => reportSeen(s.w, who(1), run.steps[0]!.id, null, s.ctx)).toThrow(/nog niet om/);
    later(s, 5);
    const card = scan(s.w, who(2), run.steps[1]!.place, s.ctx);
    expect(card.kind === "place" && card.notices.join()).not.toMatch(/Opdracht gelukt/);
    expect(run.steps[1]!.state).toBe("failed");
    expect(tasks(s.w, who(1), s.ctx)).toMatchObject([{ over: true }]);
    expect(reportSeen(s.w, who(1), run.steps[0]!.id, null, s.ctx)).toMatch(/^Dat klopt/);
  });
  test("een stap die op succes wacht, komt meteen na de scan of vervalt", () => {
    const s = setup();
    const steps = [step(1, "go"), step(1, "watch", { start: "done", place: "?2" }), step(2, "go", { place: "?2", wait: 1 })];
    const { run, who } = start(s, steps);
    expect(run.steps[0]!.place).not.toBe(run.steps[1]!.place);
    scan(s.w, who(1), run.steps[0]!.place, s.ctx);
    expect(run.steps.map((x) => x.state)).toEqual(["done", "open", "wait"]);
    const again = start(s, steps);
    later(s, 5);
    expect(again.run.steps.map((x) => x.state)).toEqual(["failed", "skipped", "skipped"]);
  });
  test("de opdracht gaat alleen naar wie het aangaat, en staat niet op het vergrendelscherm", () => {
    const s = setup(3);
    for (const p of s.players) subscribePush(s.w, p, { endpoint: `https://push/${p.name}`, p256dh: "x", auth: "y" });
    const { who } = start(s, [step(2, "go", { text: "GEHEIM" })]);
    const sent = takePushes(s.w, 40);
    expect(sent.map((x) => x.sub.endpoint)).toEqual([`https://push/${who(2).name}`]);
    expect(JSON.stringify(sent)).not.toContain("GEHEIM");
    expect(meView(s.w, who(2), s.ctx).pings).toEqual([]);
    expect(JSON.stringify(admin.view(s.w, s.ctx).runs)).not.toMatch(/Speler|GEHEIM/);
    start(s, [step(0, "note", { text: "Voor allen" }), step(1, "note", { text: "Voor jou" })]);
    const got = s.players.map((p) => meView(s.w, p, s.ctx).pings.map((x) => x.text));
    expect(got.every((x) => x.includes("Voor allen"))).toBe(true);
    expect(got.filter((x) => x.includes("Voor jou"))).toHaveLength(1);
  });
  test("niemand let op zichzelf; het event zegt hoeveel spelers het nodig heeft", () => {
    const s = setup();
    expect(() => admin.saveEvent(s.w, null, "Fout", [step(1, "watch"), step(1, "go")], s.ctx)).toThrow(/zichzelf/);
    admin.saveEvent(s.w, null, "Drie", [step(1, "watch"), step(3, "go")], s.ctx);
    expect(admin.view(s.w, s.ctx).events[0]!.players).toBe(3);
    expect(() => admin.startEvent(s.w, s.w.events![0]!.id, s.ctx)).toThrow(/minstens 3/);
    for (const bad of [{ text: " " }, { minutes: 0 }, { place: "weg" }, { role: 5 }, { wait: 1.5 }])
      expect(() => admin.saveEvent(s.w, null, "Fout", [step(1, "go", bad)], s.ctx)).toThrow(/^Stap 1/);
  });
  test("wie naar huis is, wordt vervangen; zonder vervanger mislukt de stap", () => {
    const s = setup(3);
    const { run, who } = start(s, [step(1, "watch"), step(2, "go", { wait: 1 })]);
    const gone = who(2);
    setPresent(s.w, gone, false, s.ctx);
    later(s, 1);
    expect(run.steps[1]!.playerId).not.toBe(gone.id);
    expect(run.steps[1]!.playerId).not.toBe(who(1).id);
    const d = setup(2);
    const r = start(d, [step(1, "watch"), step(2, "go", { wait: 1 })]);
    setPresent(d.w, r.who(2), false, d.ctx);
    later(d, 1);
    expect(r.run.steps[1]!.state).toBe("failed");
  });
  test("weggooien: een ander neemt de opdracht over, en zonder ander stopt hij", () => {
    const s = setup(3);
    const r = start(s, [step(1, "watch", { minutes: 5 }), step(2, "go", { minutes: 5 })]);
    const watch = r.run.steps[0]!;
    const first = r.who(1);
    const doer = r.who(2);
    const spare = s.players.find((p) => p !== first && p !== doer)!;
    later(s, 3.5);
    expect(tasks(s.w, first, s.ctx)[0]!.status).toBe("late");
    expect(() => dropTask(s.w, spare, watch.id, s.ctx)).toThrow(/al klaar/);
    dropTask(s.w, first, watch.id, s.ctx);
    expect(tasks(s.w, first, s.ctx)).toEqual([]);
    expect(tasks(s.w, spare, s.ctx)).toMatchObject([{ id: watch.id, status: "new", until: s.ctx.now + 5 * MIN }]);
    dropTask(s.w, spare, watch.id, s.ctx);
    expect(watch.state).toBe("failed");
    expect(tasks(s.w, doer, s.ctx)).toHaveLength(1);
  });
  test("voorbeelden werken met elk aantal spelers en komen altijd tot een eind", () => {
    for (let n = 2; n <= 12; n++) for (let seed = 1; seed < 8; seed++) {
      const s = setup(n, seed * 97);
      admin.addEventExamples(s.w, s.ctx);
      admin.addEventExamples(s.w, s.ctx);
      expect(s.w.events).toHaveLength(4);
      for (const e of admin.view(s.w, s.ctx).events) if (e.players <= n) admin.startEvent(s.w, e.id, s.ctx);
      for (const r of s.w.game!.runs) for (const x of r.steps) expect(x.text).not.toMatch(/[{}?]/);
      for (let i = 0; i < 40; i++) {
        later(s, 1);
        for (const p of s.players) for (const t of tasks(s.w, p, s.ctx)) {
          const x = s.w.game!.runs.flatMap((r) => r.steps).find((y) => y.id === t.id)!;
          if (s.ctx.rand() < 0.3 && t.kind === "go") scan(s.w, p, x.place, s.ctx);
          if (s.ctx.rand() < 0.2 && t.kind === "watch") reportSeen(s.w, p, t.id, t.people[0]!.id, s.ctx);
        }
      }
      expect(admin.view(s.w, s.ctx).runs.some((r) => r.running)).toBe(false);
      expect(nextPing(s.w, s.ctx.now)).toBeNull();
    }
  });
  test("events blijven bij een nieuw spel, lopende stoppen bij napraten, een spel uit 0.10 werkt door", () => {
    const s = setup();
    const { run } = start(s, [step(1, "go")]);
    expect(() => admin.deleteCard(s.w, run.steps[0]!.place)).toThrow(/in gebruik/);
    admin.setTalk(s.w, true);
    expect(run.steps[0]!.state).toBe("skipped");
    expect(() => admin.startEvent(s.w, s.w.events![0]!.id, s.ctx)).toThrow(/dossiers/);
    admin.newGame(s.w, 10, s.ctx);
    expect(s.w.events).toHaveLength(1);
    expect(s.w.game!.runs).toEqual([]);
    delete (s.w.game as { runs?: unknown }).runs;
    delete s.w.events;
    expect(admin.view(upgrade(s.w, s.ctx), s.ctx)).toMatchObject({ events: [], runs: [] });
  });
});
