// Lijnen lezen en schrijven. Je ziet de kaart zoals een speler hem krijgt, en typt er met Bewerk direct op; eronder staat in gewone zinnen wat er daarna gebeurt.
import { effectKeys, problemsOf, type Effect, type EffectKind, type Item, type Line, type LineStart, type RolePick, type Task } from "../game/lines";
import { inOrder, keyLabel, roleOf, tellBegin, tellEffects, tellGoal, tellLine } from "../game/tell";
import type { WorldState } from "../game/engine";
import type { AdminView } from "../game/views";
import { confirmButton, h, some } from "./dom";
import { showNewest } from "./play";
import { currentPlayer, phone, playerPicker, updatePhone } from "./stage";
import { act, state } from "./state";

/** De lijn die openstaat. Blijft van ons, ook als het scherm ververst. */
let draft: Line | null = null;
let itemsOpen = false;
/** Van welke opdracht de instellingen openstaan */
let openTask: string | null = null;
/** Zonder bewerken is de lijn alleen te lezen */
let editing = false;
let dirty = false;
/** Nog nooit bewaard, dus annuleren gooit hem weg */
let fresh = false;
let drawn = "";

export const editorBusy = () => editing;
const id = (letter: string) => letter + Math.random().toString(36).slice(2, 9);
const COLORS = 6;
const color = (line: Line, role: string) => `role c${line.roles.findIndex((r) => r.id === role) % COLORS}`;

const layout = h("div", { class: "editor" });
const listBox = h("div", { class: "column line-list" });
const page = h("div", { class: "column line-page" });
const phoneBox = h("div", { class: "column phone-column" });
layout.replaceChildren(listBox, page, phoneBox);
/** Deze stukken verversen tijdens het typen, zonder de velden aan te raken */
const status = h("span", { class: "small", role: "status" });
const story = h("ol", { class: "retold" });
const general = h("div", {});

const things = () => ({ items: state.view!.items, spots: state.view!.spots });

function touch(redraw = false) {
  dirty = true;
  if (redraw) drawPage();
  else refreshText();
}

function stopEditing() {
  editing = dirty = fresh = false;
  state.error = "";
  drawn = "";
  state.render();
  if (openTask) page.querySelector(`[data-task="${openTask}"]`)?.scrollIntoView({ block: "center" });
  openTask = null;
}
async function save() {
  // Een mislukte poging laat alles staan, met de reden erbij
  if (await act("saveLine", { line: draft }, true)) stopEditing();
  else if (state.view) refreshText();
  else state.render();
}
function cancel() {
  if (fresh) draft = null;
  stopEditing();
}
/** Eerst kiezen wat er met je wijzigingen gebeurt, dan pas ergens anders heen */
function mayLeave(): boolean {
  if (!editing || !dirty) return true;
  state.error = "Kies eerst Bewaar of Annuleer.";
  refreshText();
  status.scrollIntoView({ block: "center" });
  return false;
}
addEventListener("beforeunload", (e) => { if (editing && dirty) e.preventDefault(); });

function tryOut(action: string, body: object) {
  showNewest();
  void act(action, body);
}

/** Alles wat uit de lijn volgt, maar waar je niet in typt */
function refreshText() {
  if (!draft || itemsOpen) return;
  const v = state.view!;
  const problems = problemsOf({ cards: v.cards, spots: v.spots, items: v.items, game: null } as unknown as WorldState, draft);
  status.textContent = !editing ? "" : state.error || (dirty ? "Nog niet bewaard" : "");
  status.className = state.error ? "small bad" : "small";
  story.replaceChildren(...tellLine(draft, things()).map((s) => h("li", {}, s)) as Node[]);
  const show = (box: Element, task: string | null) => box.replaceChildren(...problems.filter((p) => p.task === task).map((p) => h("p", { class: "todo-line" }, p.text)) as Node[]);
  show(general, null);
  for (const card of page.querySelectorAll<HTMLElement>("[data-task]")) {
    const task = draft.tasks.find((t) => t.id === card.dataset.task);
    if (!task) continue;
    show(card.querySelector(".todo-lines")!, task.id);
    card.querySelector(".what")!.replaceChildren(...sentences(draft, task) as Node[]);
  }
}

function sentences(line: Line, task: Task): HTMLElement[] {
  return [h("p", {}, `${tellGoal(line, task, things())}.`), ...effectKeys(task).flatMap((key) => {
    const effects = task.then[key] ?? [];
    return effects.length === 0 ? [] : [h("p", { class: `outcome ${key === "failed" ? "failed" : key === "done" ? "done" : "choice"}` },
      h("strong", {}, `${keyLabel(line, task, key, things())}? `), tellEffects(line, effects, things()))];
  })];
}

// ---------- kleine bouwstenen ----------

type Option = [value: string, label: string];
function pick(value: string, options: Option[], set: (v: string) => void, label: string, redraw = true) {
  const known = options.some(([v]) => v === value);
  const el = h("select", { "aria-label": label, change: () => { set(el.value); touch(redraw); } },
    !known && h("option", { value, selected: true }, "Kies..."), ...options.map(([v, name]) => h("option", { value: v, selected: v === value }, name)));
  return el;
}
const button = (label: string, click: () => void, cls = "small-button quiet") => h("button", { type: "button", class: cls, click }, label);
const field = (value: string, set: (v: string) => void, props: Record<string, string>) => {
  const el = h("input", { value, ...props, input: () => { set(el.value); touch(); } });
  return el;
};
const minutes = (value: number | null, set: (n: number | null) => void, label: string, max = 240) => {
  const el = h("input", { type: "number", min: 0, max, value: value ?? "", placeholder: "geen", class: "number", "aria-label": label,
    input: () => { const n = Math.round(Number(el.value)); set(el.value === "" || !(n > 0) ? null : Math.min(n, max)); touch(); } });
  return el;
};
const check = (label: string, on: boolean, set: (v: boolean) => void) => {
  const el = h("input", { type: "checkbox", checked: on, change: () => { set(el.checked); touch(); } });
  return h("label", { class: "check" }, el, label);
};
const spotOptions = (): Option[] => state.view!.spots.map((s) => [s.id, s.name]);
const roleOptions = (line: Line): Option[] => line.roles.map((r) => [r.id, r.name || "Zonder naam"]);

/** Kies spullen, of maak ze ter plekke */
function itemPick(value: string, set: (v: string) => void, none: string | null) {
  const box = h("span", { class: "item-pick" });
  const el = h("select", { "aria-label": "Spullen", change: () => {
    if (el.value !== "+") { set(el.value); return touch(true); }
    const name = h("input", { placeholder: "Naam, dan Enter", maxlength: "60", keydown: async (e) => {
      if ((e as KeyboardEvent).key !== "Enter" || !name.value.trim()) return;
      const item: Item = { id: id("i"), name: name.value, text: "", hidden: false };
      if (await act("saveItem", item, true)) { set(item.id); touch(true); }
      else state.render();
    } });
    box.replaceChildren(name);
    name.focus();
  } },
    none !== null && h("option", { value: "", selected: value === "" }, none),
    none === null && !state.view!.items.some((i) => i.id === value) && h("option", { value, selected: true }, "Kies..."),
    ...state.view!.items.map((i) => h("option", { value: i.id, selected: i.id === value }, i.name)), h("option", { value: "+" }, "Iets nieuws..."));
  box.replaceChildren(el);
  return box;
}

const newTask = (name = ""): Task => ({
  id: id("t"), name, text: "", begin: null, gives: "", goal: "scan", scans: [{ id: id("s"), by: "", what: "" }], needs: [], ask: "choice", question: "",
  options: [], right: "", minutes: null, tries: null, clock: false, then: {},
});
const newLine = (): Line => {
  const first = { ...newTask(), begin: { role: "r1", kind: "start" as const, minutes: 0, spot: "", item: "" } };
  return { id: id("l"), rev: 0, name: "", on: false, repeat: true, start: "round", spot: "", roles: [{ id: "r1", name: "Agent", pick: "random" }, { id: "r2", name: "Doelwit", pick: "random" }], tasks: [first] };
};

// ---------- één opdracht ----------

const DO: Option[] = [["start", "krijgt opdracht"], ["note", "krijgt een briefje"], ["give", "krijgt spullen"], ["take", "raakt spullen kwijt"],
  ["chip", "krijgt een fiche"], ["hint", "krijgt een hint"], ["close", "hoeft niet meer"]];

function effectRow(line: Line, task: Task, key: string, e: Effect): HTMLElement {
  const list = task.then[key]!;
  const tasks: Option[] = [...line.tasks.filter((t) => t !== task).map((t): Option => [t.id, t.name || "Zonder naam"]), ...(e.do === "start" ? [["+", "Nieuwe opdracht..."] as Option] : [])];
  const arg = e.do === "start" || e.do === "close" ? pick(e.arg, tasks, (v) => {
    if (v !== "+") { e.arg = v; return; }
    const next = newTask();
    line.tasks.push(next);
    e.arg = openTask = next.id;
  }, "Welke opdracht")
    : e.do === "give" || e.do === "take" ? itemPick(e.arg, (v) => { e.arg = v; }, null)
    : e.do === "note" ? field(e.arg, (v) => { e.arg = v; }, { placeholder: "Wat staat er op het briefje", maxlength: "400", class: "wide-field", "aria-label": "Briefje" }) : false;
  return h("div", { class: "effect" },
    pick(e.role, [...roleOptions(line), ["me", "Wie dit deed"], ["*", "Iedereen"]], (v) => { e.role = v; }, "Wie"),
    pick(e.do, DO, (v) => { e.do = v as EffectKind; e.arg = ""; }, "Wat"), arg,
    h("button", { type: "button", class: "remove", "aria-label": "Haal weg", click: () => { list.splice(list.indexOf(e), 1); touch(true); } }, "×"));
}

function outcomeBox(line: Line, task: Task, key: string): HTMLElement {
  return h("div", { class: `outcome-box ${key === "failed" ? "failed" : key === "done" ? "done" : "choice"}` },
    h("strong", {}, `${keyLabel(line, task, key, things())}?`),
    ...(task.then[key] ?? []).map((e) => effectRow(line, task, key, e)),
    button("Voeg iets toe", () => { (task.then[key] ??= []).push({ role: roleOf(line, task) || line.roles[0]!.id, do: "note", arg: "" }); touch(true); }));
}

function scanRows(line: Line, task: Task): (HTMLElement | false)[] {
  const doer = roleOf(line, task);
  const what: Option[] = [...line.roles.filter((r) => r.id !== doer || task.scans.some((s) => s.by && s.by !== doer)).map((r): Option => [`id:${r.id}`, `de ID-kaart van ${r.name}`]),
    ...line.roles.filter((r) => r.pick === "scan").map((r): Option => [`any:${r.id}`, `de ID-kaart van een ander (wordt ${r.name})`]),
    ...spotOptions().map(([v, name]): Option => [`spot:${v}`, name])];
  return [
    ...task.scans.map((s) => h("div", { class: "effect" },
      pick(s.by === doer ? "" : s.by, [["", line.roles.find((r) => r.id === doer)?.name ?? "De speler"], ...roleOptions(line).filter(([r]) => r !== doer)], (v) => { s.by = v; }, "Wie scant"),
      h("span", {}, "scant"), pick(s.what, what, (v) => { s.what = v; }, "Wat"),
      task.scans.length > 1 && h("button", { type: "button", class: "remove", "aria-label": "Haal weg", click: () => { task.scans.splice(task.scans.indexOf(s), 1); touch(true); } }, "×"))),
    task.scans.length < 8 && button(task.scans.length ? "Of iets anders scannen" : "Kies wat", () => { task.scans.push({ id: id("s"), by: "", what: "" }); touch(true); }),
    h("div", { class: "effect" }, h("span", {}, "Alleen met"), itemPick(task.needs[0] ?? "", (v) => { task.needs = v ? [v, ...task.needs.slice(1)] : []; }, "niets speciaals"), h("span", {}, "op zak")),
  ];
}

function answerRows(line: Line, task: Task): (Node | false)[] {
  return [
    field(task.question, (v) => { task.question = v; }, { placeholder: "De vraag", maxlength: "200", "aria-label": "De vraag" }),
    pick(task.ask, [["choice", "Kiezen uit knoppen"], ["typed", "Een woord of code intypen"], ["who", "Een speler aanwijzen"]], (v) => {
      task.ask = v as Task["ask"];
      task.right = "";
      if (v === "choice") while (task.options.length < 2) task.options.push({ id: id("o"), text: "" });
    }, "Hoe antwoord je"),
    ...(task.ask === "choice" ? [
      ...task.options.map((o, i) => h("div", { class: "effect" }, field(o.text, (v) => { o.text = v; }, { placeholder: `Keuze ${i + 1}`, maxlength: "60", class: "wide-field", "aria-label": `Keuze ${i + 1}` }),
        task.options.length > 2 && h("button", { type: "button", class: "remove", "aria-label": "Haal weg", click: () => { task.options.splice(i, 1); touch(true); } }, "×"))),
      task.options.length < 8 && button("Nog een keuze", () => { task.options.push({ id: id("o"), text: "" }); touch(true); }),
    ] : task.ask === "typed" ? [field(task.right, (v) => { task.right = v; }, { placeholder: "Het goede antwoord", maxlength: "60", "aria-label": "Het goede antwoord" })]
      : [h("div", { class: "effect" }, h("span", {}, "Goed is"), pick(task.right, roleOptions(line), (v) => { task.right = v; }, "Wie is goed"))]),
  ];
}

function settings(line: Line, task: Task): HTMLElement {
  const b = task.begin;
  const goal = (g: Task["goal"], label: string) => h("button", { type: "button", "aria-pressed": task.goal === g ? "true" : "false", click: () => {
    task.goal = g;
    if (g === "scan" && task.scans.length === 0) task.scans.push({ id: id("s"), by: "", what: "" });
    if (g === "answer" && task.ask === "choice") while (task.options.length < 2) task.options.push({ id: id("o"), text: "" });
    touch(true);
  } }, label);
  const fresh = (kind: "start" | "scan", mins = 0) => ({ role: b?.role ?? (roleOf(line, task) || line.roles[0]!.id), kind, minutes: mins, spot: "", item: "" });
  const how = !b ? "next" : b.kind === "scan" ? "scan" : b.minutes > 0 ? "later" : "start";
  return h("div", { class: "settings" },
    h("h3", {}, "Wanneer begint het?"),
    h("div", { class: "effect" },
      pick(how, [["start", "Meteen"], ["later", "Na een tijdje"], ["scan", "Bij een scan"], ["next", "Als vervolg van een andere opdracht"]], (v) => {
        task.begin = v === "next" ? null : v === "scan" ? fresh("scan") : fresh("start", v === "later" ? 10 : 0);
      }, "Wanneer"),
      b && h("span", {}, "voor"), b && pick(b.role, roleOptions(line), (v) => { b.role = v; }, "Voor wie")),
    how === "later" && h("div", { class: "effect" }, h("span", {}, "Na"), minutes(b!.minutes, (n) => { b!.minutes = n ?? 1; }, "Minuten wachten"), h("span", {}, "minuten")),
    how === "scan" && h("div", { class: "effect" }, h("span", {}, "Als die speler"), pick(b!.spot, spotOptions(), (v) => { b!.spot = v; }, "Plek"), h("span", {}, "scant met"),
      itemPick(b!.item, (v) => { b!.item = v; }, "niets speciaals")),
    h("h3", {}, "Wat moet je doen?"),
    h("div", { class: "goals" }, goal("scan", "Scannen"), goal("answer", "Antwoorden"), goal("read", "Alleen lezen")),
    ...(task.goal === "scan" ? scanRows(line, task) : task.goal === "answer" ? answerRows(line, task) : []),
    task.goal !== "read" && h("div", { class: "effect" }, h("span", {}, "Tijd"), minutes(task.minutes, (n) => { task.minutes = n; }, "Minuten"), h("span", {}, "minuten"),
      task.goal === "answer" && task.ask !== "choice" && h("span", {}, "Pogingen"),
      task.goal === "answer" && task.ask !== "choice" && minutes(task.tries, (n) => { task.tries = n; }, "Pogingen", 20),
      check("Grote klok", task.clock, (v) => { task.clock = v; })),
    h("div", { class: "effect" }, h("span", {}, "Je krijgt erbij"), itemPick(task.gives, (v) => { task.gives = v; }, "niets")),
    h("h3", {}, "En dan?"),
    ...effectKeys(task).map((key) => outcomeBox(line, task, key)),
    confirmButton("Verwijder deze opdracht", "Zeker weten?", () => {
      line.tasks.splice(line.tasks.indexOf(task), 1);
      for (const t of line.tasks) for (const [key, list] of Object.entries(t.then)) t.then[key] = list.filter((e) => !((e.do === "start" || e.do === "close") && e.arg === task.id));
      touch(true);
    }, "small-button quiet"));
}

const MAX_TEXT = 500;

function taskCard(v: AdminView, line: Line, task: Task): HTMLElement {
  const doer = roleOf(line, task);
  const player = v.game?.players.find((p) => p.id === currentPlayer());
  const card = (paper: Node[], ...rest: (HTMLElement | false)[]) => h("article", { class: `task-card ${doer ? color(line, doer) : ""}`, "data-task": task.id },
    h("div", { class: "who-line" }, tellBegin(line, task, things())), h("div", { class: "paper" }, ...paper),
    h("div", { class: "todo-lines" }), h("div", { class: "what" }), ...rest);
  if (!editing) return card([h("h3", {}, task.name || "Zonder naam"), h("p", { class: "story" }, task.text)],
    !!player && h("div", { class: "buttons" }, button(`Geef aan ${player.name}`, () => tryOut("giveTask", { id: line.id, task: task.id, player: player.id }))));

  const text = h("textarea", { rows: "3", maxlength: MAX_TEXT, placeholder: "Wat leest de speler? Hooguit twee zinnen.", "aria-label": "Tekst", input: () => { task.text = text.value; touch(); } });
  text.value = task.text;
  /** Zet {naam} achter de cursor of de selectie. Wat er staat, blijft staan. */
  const insert = (word: string) => {
    const at = text.selectionEnd;
    const add = `${at > 0 && !/\s/.test(text.value[at - 1]!) ? " " : ""}{${word}}`;
    if (text.value.length + add.length > MAX_TEXT) return;
    text.setRangeText(add, at, at, "end");
    task.text = text.value;
    text.focus();
    touch();
  };
  const spots = h("select", { class: "chip", "aria-label": "Plek in de tekst", change: () => { insert(spots.value); spots.value = ""; } },
    h("option", { value: "" }, "+ plek"), ...spotOptions().map(([, name]) => h("option", { value: name.toLowerCase() }, name)));
  const open = openTask === task.id;
  return card([
    field(task.name, (x) => { task.name = x; }, { placeholder: "Naam van de opdracht", maxlength: "60", class: "title-field", "aria-label": "Naam van de opdracht" }),
    text,
    h("div", { class: "inserts" }, ...line.roles.filter((r) => r.name).map((r) => button(`+ ${r.name}`, () => insert(r.name), "chip")), spots),
  ], open && settings(line, task),
    h("div", { class: "buttons" }, button(open ? "Inklappen" : "Stel in", () => { openTask = open ? null : task.id; drawPage(); })));
}

// ---------- één lijn ----------

const START: Option[] = [["round", "wordt rondgedeeld"], ["join", "komt bij binnenkomst"], ["scan", "begint bij een scan van"], ["hand", "start ik zelf"]];
const PICK: Option[] = [["random", "willekeurige speler"], ["scan", "is wie gescand wordt"], ["finder", "is wie iets vindt"]];

function readAloud() {
  speechSynthesis.cancel();
  const say = new SpeechSynthesisUtterance(tellLine(draft!, things()).join(" "));
  say.lang = "nl-NL";
  speechSynthesis.speak(say);
}

/** Verwijst ergens in de lijn nog iets naar deze rol? */
const roleUsed = (line: Line, role: string) => line.tasks.some((t) => t.begin?.role === role || t.scans.some((s) => s.by === role || s.what.endsWith(`:${role}`))
  || (t.ask === "who" && t.right === role) || Object.values(t.then).flat().some((e) => e.role === role));

function drawPage() {
  const v = state.view!;
  if (itemsOpen) return page.replaceChildren(...itemsPage(v) as Node[]);
  if (!draft) return page.replaceChildren(h("section", { class: "panel" }, h("h2", {}, "Kies een lijn"), h("p", {}, "Of maak er zelf een.")) as Node);
  const line = draft;
  const player = currentPlayer();
  const short = h("details", { class: "panel" }, h("summary", {}, h("strong", {}, "De lijn in het kort")), story,
    "speechSynthesis" in window && button("Lees voor", readAloud));
  const tasks = inOrder(line).map((t) => taskCard(v, line, t));
  if (!editing) page.replaceChildren(...some<Node>(
    h("div", { class: "line-head" }, h("h2", {}, line.name || "Zonder naam"),
      button("Bewerk", () => { editing = true; dirty = false; state.error = ""; drawn = ""; state.render(); }, "")),
    h("p", {}, `${tellLine(line, things())[0]} ${line.on ? "" : "Hij doet nu niet mee. "}${line.repeat ? "Hij mag vaker op een avond." : "Hij komt één keer per avond."}`),
    h("div", { class: "roles" }, ...line.roles.map((r, i) => h("div", { class: color(line, r.id) }, h("strong", {}, r.name),
      h("span", { class: "small" }, i === 0 ? "begint" : PICK.find(([k]) => k === r.pick)![1])))),
    general, short, ...tasks,
    h("div", { class: "buttons" },
      !!v.game && !!player && button("Start de hele lijn", () => tryOut("startLine", { id: line.id, player }), "quiet"),
      button("Maak een kopie", () => open({ ...structuredClone(line), id: id("l"), name: `${line.name} kopie`.slice(0, 60), on: false }, true), "quiet"),
      confirmButton("Verwijder de lijn", "Zeker weten?", () => { draft = null; void act("deleteLine", { id: line.id }); }, "quiet"))));
  else page.replaceChildren(...some<Node>(
    h("div", { class: "edit-bar" }, button("Bewaar", () => void save(), ""),
      dirtyCancel(), status),
    h("div", { class: "line-head" },
      field(line.name, (x) => { line.name = x; }, { placeholder: "Naam van de lijn", maxlength: "60", class: "title-field", "aria-label": "Naam van de lijn" })),
    h("div", { class: "effect" }, h("span", {}, "Deze lijn"), pick(line.start, START, (x) => { line.start = x as LineStart; }, "Hoe begint de lijn"),
      line.start === "scan" && pick(line.spot, spotOptions(), (x) => { line.spot = x; }, "Plek"),
      check("Doet mee", line.on, (x) => { line.on = x; }), check("Mag vaker op een avond", line.repeat, (x) => { line.repeat = x; })),
    h("div", { class: "roles" }, ...line.roles.map((r, i) => h("div", { class: color(line, r.id) },
      field(r.name, (x) => { r.name = x; }, { placeholder: "Naam van de rol", maxlength: "30", "aria-label": "Naam van de rol" }),
      i === 0 ? h("span", { class: "small" }, "begint") : pick(r.pick, PICK, (x) => { r.pick = x as RolePick; }, "Wie wordt dit"),
      i > 0 && !roleUsed(line, r.id) && h("button", { type: "button", class: "remove", "aria-label": "Haal deze rol weg", click: () => { line.roles.splice(i, 1); touch(true); } }, "×"))),
      line.roles.length < 12 && button("+ Rol", () => { line.roles.push({ id: id("r"), name: `Speler ${line.roles.length + 1}`, pick: "random" }); touch(true); })),
    general, short, ...tasks,
    h("div", { class: "buttons" },
      button("Nieuwe opdracht", () => { const t = newTask(); line.tasks.push(t); openTask = t.id; touch(true); }, "quiet"))));
  refreshText();
}

/** Annuleren vraagt alleen om een tweede tik als er iets te verliezen is */
function dirtyCancel() {
  let armed = false;
  const b = button("Annuleer", () => {
    if (!dirty || armed) return cancel();
    armed = true;
    b.textContent = "Wijzigingen weggooien?";
    setTimeout(() => { armed = false; b.textContent = "Annuleer"; }, 4000);
  }, "quiet");
  return b;
}

function open(line: Line, isNew = false) {
  if (!mayLeave()) return;
  itemsOpen = false;
  openTask = isNew && line.tasks.length === 1 ? line.tasks[0]!.id : null;
  draft = structuredClone(line);
  editing = fresh = isNew;
  dirty = false;
  state.error = "";
  drawn = "";
  state.render();
  scrollTo({ top: 0 });
}

function itemsPage(v: AdminView): HTMLElement[] {
  const form = (i: Item | null) => {
    const name = h("input", { value: i?.name ?? "", maxlength: "60", required: true });
    const text = h("input", { value: i?.text ?? "", maxlength: "300", placeholder: "Mag leeg blijven" });
    const hidden = h("input", { type: "checkbox", checked: !!i?.hidden });
    return h("form", { submit: (e) => { e.preventDefault(); void act("saveItem", { id: i?.id ?? id("i"), name: name.value, text: text.value, hidden: hidden.checked }); } },
      h("label", {}, "Naam", name), h("label", {}, "Wat de drager leest", text), h("label", { class: "check" }, hidden, "De drager weet het niet"),
      h("div", { class: "buttons" }, h("button", { type: "submit", class: "quiet" }, i ? "Bewaar" : "Voeg toe"),
        i && confirmButton("Verwijder", "Zeker weten?", () => void act("deleteItem", { id: i.id }))));
  };
  return [h("h2", {}, "Spullen"), h("details", { class: "panel" }, h("summary", {}, h("strong", {}, "Iets nieuws")), form(null)),
    ...v.items.map((i) => h("details", { class: "panel" }, h("summary", {}, h("strong", {}, i.name), i.hidden && h("span", { class: "small" }, " geheim")), form(i)))];
}

function loadFile() {
  const input = h("input", { type: "file", accept: ".json,application/json", change: async () => {
    let file: unknown = null;
    try { file = JSON.parse(await input.files![0]!.text()); } catch { /* de server zegt wat er mis is */ }
    // Wat openstaat kan net vervangen zijn
    if (await act("importLines", { file }, true)) { draft = null; editing = dirty = fresh = false; drawn = ""; }
    state.render();
  } });
  if (mayLeave()) input.click();
}

/** Zonder wat beheer er alleen bij laat zien */
const bareLine = ({ problems: _, players: __, played: ___, ...line }: AdminView["lines"][number]): Line => structuredClone(line);

function saveFile(v: AdminView) {
  const lines = v.lines.map(bareLine);
  const spots = v.spots.filter((s) => !s.action).map((s) => ({ id: s.id, name: s.name }));
  const url = URL.createObjectURL(new Blob([JSON.stringify({ items: v.items, spots, lines }, null, 1)], { type: "application/json" }));
  h("a", { href: url, download: "lijnen.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawList(v: AdminView) {
  const row = (l: AdminView["lines"][number]) => h("button", { type: "button", class: `line-row ${l.on ? "" : "off"}`, "aria-pressed": draft?.id === l.id && !itemsOpen ? "true" : "false",
    click: () => open(l) }, h("strong", {}, l.name || "Zonder naam"),
    h("span", {}, l.problems.length > 0 ? "nog niet af" : l.on ? `vanaf ${l.players} ${l.players === 1 ? "speler" : "spelers"}` : "doet niet mee"));
  const group = (start: LineStart, label: string) => {
    const lines = v.lines.filter((l) => l.start === start);
    return lines.length > 0 && h("section", { class: "group" }, h("h3", {}, label), ...lines.map(row));
  };
  listBox.replaceChildren(...some<Node>(
    button("Nieuwe lijn", () => open(newLine(), true), ""),
    group("join", "Bij binnenkomst"), group("round", "Rondgedeeld"), group("scan", "Door een scan"), group("hand", "Zelf starten"),
    h("button", { type: "button", class: "line-row", "aria-pressed": itemsOpen ? "true" : "false", click: () => {
      if (!mayLeave()) return;
      if (fresh) draft = null;
      editing = dirty = fresh = false;
      itemsOpen = true;
      drawn = "";
      state.render();
    } }, h("strong", {}, "Alle spullen"), h("span", {}, `${v.items.length} stuks`)),
    button("Laad lijnen uit een bestand", loadFile), v.lines.length > 0 && button("Bewaar alles als bestand", () => saveFile(v))));
}

export function linesTab(v: AdminView): HTMLElement {
  // Buiten het bewerken toont dit altijd de laatste stand
  if (draft && !editing) {
    const now = v.lines.find((l) => l.id === draft!.id);
    draft = now ? bareLine(now) : null;
  }
  if (!draft && !itemsOpen && v.lines[0]) draft = structuredClone(v.lines.find((l) => l.start === "round") ?? v.lines[0]);
  drawList(v);
  const players = v.game?.players ?? [];
  if (players.length > 0) {
    updatePhone(v);
    if (phone.parentElement !== phoneBox) phoneBox.replaceChildren(h("h2", {}, "Probeer het uit"), h("div", {}), phone);
    phoneBox.children[1]!.replaceChildren(playerPicker(v));
  } else phoneBox.replaceChildren(h("section", { class: "panel" }, h("p", {}, "Wil je opdrachten uitproberen? Zet bij Regie eerst een spel klaar.")) as Node);
  // De velden alleen opnieuw tekenen als er iets anders openstaat
  const now = JSON.stringify([draft?.id, editing || draft?.rev, itemsOpen, itemsOpen && v.items, currentPlayer(), players.map((p) => p.name), v.spots.map((s) => s.name), v.items.length]);
  if (now !== drawn) { drawn = now; drawPage(); }
  else refreshText();
  return layout;
}
