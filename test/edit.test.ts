import { expect, test } from "vitest";
import { copyOf, moveUp, putAfter, removeTask, same } from "../src/game/edit";
import { cleanLine, type Effect, type Line, type Task } from "../src/game/lines";

const go = (arg: string, role = "a"): Effect => ({ role, do: "start", arg });
const task = (id: string, then: Task["then"] = {}, first = false) => ({
  id, name: id.toUpperCase(), goal: "scan", then, ...(first ? { begin: { role: "a", kind: "start", minutes: 0, spot: "", item: "" } } : {}),
});
const make = (tasks: object[]): Line => cleanLine({ roles: [{ id: "a", name: "Agent" }, { id: "b", name: "Doelwit" }], tasks }, "x", 1);
const chain = () => make([task("t1", { done: [go("t2")] }, true), task("t2", { done: [go("t3")], failed: [go("t1")] }), task("t3")]);
const ids = (l: Line) => l.tasks.map((t) => t.id).join(" ");
const to = (l: Line, id: string, key = "done") => (l.tasks.find((t) => t.id === id)!.then[key] ?? []).map((e) => e.arg).join(" ");
const blank = (id: string) => make([task(id)]).tasks[0]!;

test("Een volgende opdracht komt ertussen en zit meteen vast", () => {
  const l = chain();
  putAfter(l, "t1", blank("n"), true);
  expect([ids(l), to(l, "t1"), to(l, "n")]).toEqual(["t1 n t2 t3", "n", "t2"]);
  putAfter(l, "t3", blank("z"), true);
  expect([ids(l), to(l, "t3"), to(l, "z")]).toEqual(["t1 n t2 t3 z", "z", ""]);
});

test("Toevoegen en weer annuleren laat de lijn zoals hij was", () => {
  const l = chain();
  putAfter(l, "t2", blank("n"), true);
  removeTask(l, "n");
  expect(same(l, chain())).toBe(true);
});

test("Bij een keuze vult de volgende opdracht een keuze die nog nergens heen gaat", () => {
  const l = make([{ ...task("t1", { x: [go("t2")] }, true), goal: "answer", ask: "choice", options: [{ id: "x", text: "Ja" }, { id: "y", text: "Nee" }] }, task("t2")]);
  putAfter(l, "t1", blank("n"), true);
  expect([to(l, "t1", "x"), to(l, "t1", "y"), to(l, "t1")]).toEqual(["t2", "n", ""]);
});

test("Weghalen verbindt wat ervoor en erna kwam, zonder rondje", () => {
  const l = chain();
  removeTask(l, "t2");
  expect([ids(l), to(l, "t1")]).toEqual(["t1 t3", "t3"]);
  const back = chain();
  removeTask(back, "t1");
  expect(to(back, "t2", "failed")).toBe("");
});

test("Een kopie komt tussen het origineel en wat erna kwam", () => {
  const l = chain();
  putAfter(l, "t2", copyOf(l.tasks[1]!, "k"), true);
  expect([ids(l), to(l, "t2"), to(l, "k"), l.tasks[2]!.name]).toEqual(["t1 t2 k t3", "k", "t3", "T2 kopie"]);
});

test("Naar boven draait ook de volgorde in het spel om", () => {
  const l = chain();
  moveUp(l, "t3");
  expect([ids(l), to(l, "t1"), to(l, "t3"), to(l, "t2")]).toEqual(["t1 t3 t2", "t3", "t2", ""]);
  const first = chain();
  moveUp(first, "t2");
  expect([ids(first), first.tasks[0]!.begin?.kind, first.tasks[1]!.begin, to(first, "t2"), to(first, "t1")]).toEqual(["t2 t1 t3", "start", null, "t1", "t3"]);
});

test("Losse opdrachten wisselen alleen van plek, en twee keer wisselen is terug", () => {
  const l = make([task("t1", { done: [go("t2"), go("t3", "b")] }, true), task("t2"), task("t3")]);
  const was = structuredClone(l);
  moveUp(l, "t3");
  expect([ids(l), to(l, "t1")]).toEqual(["t1 t3 t2", "t2 t3"]);
  moveUp(l, "t2");
  expect(same(l, was)).toBe(true);
  const c = chain();
  moveUp(c, "t3");
  moveUp(c, "t2");
  expect(same(c, chain())).toBe(true);
});
