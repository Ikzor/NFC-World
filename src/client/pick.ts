// Kiezen uit wat er al is, of ter plekke iets nieuws maken: spullen, teams, lijnen en voorwaarden
import { CONDS, type Cond, type CondKind } from "../game/content";
import { tellCond } from "../game/tell";
import type { Item, Line, Task } from "../game/lines";
import { FIXED, FIXED_IDS, type GameEvent, type Team } from "../game/starts";
import type { AdminView } from "../game/views";
import { h, some } from "./dom";
import { act, cardName, state } from "./state";

export const newId = (letter: string) => letter + Math.random().toString(36).slice(2, 9);
export type Option = [value: string, label: string];

interface Named {
  label: string;
  value: string;
  options: Option[];
  /** Hoe "niets" heet; null als er iets gekozen moet worden */
  none?: string | null;
  /** Wat er onderaan staat om iets nieuws te maken, en wat er dan gebeurt. Geeft de nieuwe code, of null als het niet lukte. */
  fresh: string;
  make: (name: string) => Promise<string | null>;
  set: (v: string) => void;
  after: () => void;
}
function namedPick({ label, value, options, none = null, fresh, make, set, after }: Named) {
  const box = h("span", { class: "item-pick" });
  const el = h("select", { "aria-label": label, change: () => {
    if (el.value !== "+") { set(el.value); return after(); }
    let busy = false;
    const name = h("input", { placeholder: "Naam, dan Enter", maxlength: "40", "aria-label": `${label}: naam`, keydown: async (e) => {
      const { key } = e as KeyboardEvent;
      if (key === "Escape") return after();
      if (key !== "Enter" || busy || !name.value.trim()) return;
      e.preventDefault();
      busy = true;
      const made = await make(name.value.trim());
      busy = false;
      if (made) set(made);
      if (state.view) after();
      else state.render();
    } });
    box.replaceChildren(name);
    name.focus();
  } },
    none !== null ? h("option", { value: "", selected: value === "" }, none) : !options.some(([v]) => v === value) && h("option", { value, selected: true }, "Kies..."),
    ...options.map(([v, name]) => h("option", { value: v, selected: v === value }, name)), h("option", { value: "+" }, fresh));
  box.replaceChildren(el);
  return box;
}

const options = (list: { id: string; name: string }[]): Option[] => list.map((x) => [x.id, x.name || "Zonder naam"]);

export const itemPick = (value: string, set: (v: string) => void, none: string | null, after: () => void) => namedPick({
  label: "Spullen", value, options: options(state.view!.items), none, fresh: "Iets nieuws...", set, after,
  make: async (name) => {
    const item: Item = { id: newId("i"), name, text: "", hidden: false };
    return (await act("saveItem", item, true)) ? item.id : null;
  },
});
export const teamPick = (value: string, set: (v: string) => void, after: () => void) => namedPick({
  label: "Team", value, options: options(state.view!.teams), fresh: "Nieuw team...", set, after,
  make: async (name) => {
    const team: Team = { id: newId("m"), name };
    return (await act("saveTeam", team, true)) ? team.id : null;
  },
});
/** Een nieuwe gebeurtenis gebeurt eerst alleen met de knop in Regie */
export const eventPick = (value: string, set: (v: string) => void, after: () => void) => namedPick({
  label: "Gebeurtenis", value, options: options(state.view!.happenings), fresh: "Nieuwe gebeurtenis...", set, after,
  make: async (name) => {
    const event = newEvent(name);
    return (await act("saveEvent", event, true)) ? event.id : null;
  },
});
export const newEvent = (name = ""): GameEvent => ({ id: newId("g"), name, time: "", zone: "", since: 0, then: [] });
/** Een nieuwe lijn is hier alleen een naam; schrijven kan daarna. stories: waar hij bij hoort. */
export const linePick = (value: string, set: (v: string) => void, after: () => void, stories: string[] = [], not = "") => namedPick({
  label: "Welke lijn", value, options: options(state.view!.lines.filter((l) => l.id !== not)), fresh: "Nieuwe lijn...", set, after,
  make: async (name) => {
    const line = { ...newLine(), name, on: true };
    return (await act("saveLine", { line, stories }, true)) ? line.id : null;
  },
});

export const newTask = (name = ""): Task => ({
  id: newId("t"), name, text: "", begin: null, gives: "", goal: "scan", scans: [{ id: newId("s"), by: "", what: "" }], needs: [], ask: "choice", question: "",
  options: [], right: "", minutes: null, tries: null, clock: false, then: {},
});
export const newLine = (): Line => {
  const first = { ...newTask(), begin: { role: "r1", kind: "start" as const, minutes: 0, spot: "", item: "" } };
  return { id: newId("l"), rev: 0, name: "", on: false, repeat: true, roles: [{ id: "r1", name: "Agent", pick: "random" }, { id: "r2", name: "Doelwit", pick: "random" }], tasks: [first] };
};

/** Alles waar een lijn kan beginnen */
export const sources = (v: AdminView): Option[] => [
  ...FIXED_IDS.map((id): Option => [id, FIXED[id].name]),
  ...v.cards.filter((c) => c.kind === "place" || c.kind === "prop" || c.kind === "secret").map((c): Option => [c.code, cardName(c)]),
  ...v.spots.filter((s) => !s.now && !s.gone).map((s): Option => [s.id, s.name]),
];

/** Voorwaarden bij iets wat je kunt doen. other: er is iemand anders gescand. */
export function condRows(list: Cond[], other: boolean, set: (list: Cond[]) => void, after: () => void): HTMLElement {
  const kinds = (Object.keys(CONDS) as CondKind[]).filter((k) => other || !CONDS[k].other);
  const row = (c: Cond, i: number) => {
    const { arg } = CONDS[c.is];
    const setArg = (v: string) => { c.arg = v; };
    const el = h("select", { "aria-label": "Voorwaarde", change: () => {
      const is = el.value as CondKind;
      Object.assign(c, { is, arg: CONDS[is].arg === arg ? c.arg : "" });
      after();
    } }, ...kinds.map((k) => h("option", { value: k, selected: k === c.is }, CONDS[k].label)));
    return h("div", { class: "effect" }, h("span", {}, i === 0 ? "Alleen als" : "en"), el,
      arg === "item" && itemPick(c.arg, setArg, null, after), arg === "team" && teamPick(c.arg, setArg, after), arg === "line" && linePick(c.arg, setArg, after), arg === "event" && eventPick(c.arg, setArg, after),
      h("button", { type: "button", class: "remove", "aria-label": "Haal weg", click: () => { set(list.filter((x) => x !== c)); after(); } }, "×"));
  };
  return h("div", { class: "conds" }, ...some<HTMLElement>(...list.map(row),
    list.length < 6 && h("button", { type: "button", class: "small-button quiet", click: () => { set([...list, { is: other ? "sameTeam" : "item", arg: "" }]); after(); } }, "+ Voorwaarde")));
}
export const tellConds = (v: AdminView, list: Cond[] | undefined) => (list?.length ? `Alleen als ${list.map((c) => tellCond(c, v)).join(" en ")}.` : "");
