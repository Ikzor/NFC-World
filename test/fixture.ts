// Twee kale lijnen waarin elk onderdeel een keer voorkomt
import type { Effect, EffectKind, Line, RolePick, Task } from "../src/game/lines";

const to = (role: string, kind: EffectKind, arg = ""): Effect => ({ role, do: kind, arg });
const role = (id: string, name: string, pick: RolePick = "random") => ({ id, name, pick });
const begin = (r: string, minutes = 0) => ({ role: r, kind: "start" as const, minutes, spot: "", item: "" });
const task = (id: string, rest: Partial<Task>): Task => ({
  id, name: `Opdracht ${id}`, text: `Tekst ${id}.`, begin: null, gives: "", goal: "read", scans: [], needs: [], ask: "choice", question: "", options: [], right: "",
  minutes: null, tries: null, clock: false, then: {}, ...rest,
});
/** Nog in de vorm van 0.21, met de start in de lijn: zulke bestanden moeten blijven werken */
const line = (id: string, start: string, roles: Line["roles"], tasks: Task[], spot = ""): Line & { start: string; spot: string } =>
  ({ id, rev: 1, name: `Lijn ${id}`, on: true, repeat: true, start, spot, roles, tasks });

export const story = {
  items: [{ id: "steen", name: "De steen", text: "Grijs.", hidden: false }, { id: "veer", name: "De veer", text: "", hidden: true }],
  spots: [{ id: "DOOS", name: "De doos" }],
  lines: [
    line("een", "round", [role("a", "Alfa"), role("b", "Beta")], [
      task("A1", { text: "Vind {Beta}. {bar} is dicht.", begin: begin("a"), goal: "scan", scans: [{ id: "s1", by: "", what: "id:b" }], minutes: 10,
        then: { done: [to("b", "give", "veer"), to("a", "start", "A2")], failed: [to("b", "note", "Alfa was te laat: {codenaam Alfa}.")] } }),
      task("A2", { goal: "scan", scans: [{ id: "s1", by: "b", what: "spot:BAR" }] }),
      task("A3", { begin: { role: "b", kind: "scan", minutes: 0, spot: "KEUKEN", item: "veer" }, goal: "scan", scans: [{ id: "s1", by: "", what: "spot:KEUKEN" }], needs: ["veer"],
        then: { done: [to("b", "take", "veer"), to("a", "close", "A2"), to("b", "give", "steen"), to("b", "start", "A4")] } }),
      task("A4", { goal: "answer", question: "Links of rechts?", options: [{ id: "o1", text: "Links" }, { id: "o2", text: "Rechts" }], minutes: 15,
        then: { o1: [to("me", "chip")], o2: [to("*", "note", "Rechts dus.")], failed: [to("a", "hint")] } }),
    ]),
    line("twee", "scan", [role("a", "Alfa"), role("b", "Beta"), role("c", "Gamma", "scan"), role("d", "Delta", "finder")], [
      task("B1", { begin: begin("a"), goal: "answer", ask: "typed", question: "Welk getal?", right: "42", tries: 2, minutes: 20, clock: true,
        then: { done: [to("a", "start", "B3")], failed: [to("b", "chip")] } }),
      task("B2", { begin: begin("b", 1), goal: "answer", ask: "who", question: "Wie is Alfa?", right: "a", tries: 1, minutes: 20 }),
      task("B3", { goal: "scan", scans: [{ id: "s1", by: "", what: "any:c" }, { id: "s2", by: "", what: "spot:TUIN" }], then: { s1: [to("c", "chip")], s2: [to("a", "chip")] } }),
      task("B4", { begin: { role: "d", kind: "scan", minutes: 0, spot: "DOOS", item: "" } }),
    ], "DOOS"),
  ],
};
