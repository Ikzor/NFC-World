import { expect, test } from "vitest";
import { EXAMPLES } from "../src/game/starters";
import { story } from "./fixture";

const LINES = story.lines;
import { inOrder, roleOf, tellLine } from "../src/game/tell";

const t = { items: story.items, spots: [...EXAMPLES, ...story.spots] };

test("elke beginlijn is na te vertellen", () => {
  for (const line of LINES) {
    const all = tellLine(line, t).join(" ");
    expect(all).not.toMatch(/undefined|een opdracht”|een plek|spullen|\.\.|\.”\./);
    expect(inOrder(line)).toHaveLength(line.tasks.length);
    for (const task of line.tasks) expect(line.roles.map((r) => r.id)).toContain(roleOf(line, task));
  }
});

test("een lijn in gewone zinnen", () => {
  expect(tellLine(LINES[0]!, t)[0]).toBe("Deze lijn start je zelf.");
  expect(tellLine(LINES[0]!, t, ["De bar", "Vaste tijden"]).slice(0, 4)).toEqual([
    "Deze lijn begint bij: de bar, Vaste tijden.",
    "Alfa krijgt “Opdracht A1”. Alfa scant de ID-kaart van Beta binnen 10 minuten.",
    "Lukt het? Beta krijgt de veer, zonder het te weten. Alfa krijgt opdracht “Opdracht A2”.",
    "Mislukt het? Beta leest: “Alfa was te laat: {codenaam Alfa}.”",
  ]);
});

test("een kringetje van opdrachten loopt niet vast", () => {
  const line = structuredClone(LINES[0]!);
  for (const task of line.tasks) Object.assign(task, { begin: null, then: { done: [{ role: "me", do: "start", arg: line.tasks[0]!.id }] } });
  expect(tellLine(line, t).length).toBeGreaterThan(1);
});
