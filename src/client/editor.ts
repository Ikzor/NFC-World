// Stories en lijnen lezen en schrijven. Je ziet de kaart zoals een speler hem krijgt, en typt er met Bewerk direct op; eronder staat in gewone zinnen wat er daarna gebeurt. Elke opdracht bewaar je apart.
import { copyOf, moveUp, putAfter, removeTask, same } from "../game/edit";
import { effectKeys, MAX_TASKS, problemsOf, type Effect, type EffectKind, type Item, type Line, type RolePick, type Task } from "../game/lines";
import { keyLabel, oneChoice, roleOf, tellBegin, tellGoal, tellLine, tellStep } from "../game/tell";
import { endDot, eventProblems, layersOf, leadsTo, linksOf, type EventDo, type GameEvent, type Starter, type Story, type Team } from "../game/starts";
import type { WorldState } from "../game/engine";
import type { AdminView } from "../game/views";
import { cancelButton, clock, confirmButton, h, some } from "./dom";
import { eventPick, itemPick as anyItem, linePick, newEvent, newId as id, newLine, newTask, sources, teamPick, tellConds, type Option } from "./pick";
import { showNewest } from "./play";
import { currentPlayer, eventButton, phone, playerPicker, updatePhone } from "./stage";
import { act, state } from "./state";

/** De lijn die openstaat, zoals hij bewaard is */
let line: Line | null = null;
/** Opdrachten die openstaan om te bewerken, met wat er nog niet bewaard is */
const drafts = new Map<string, Task>();
/** Net gemaakt en nog nooit bewaard: annuleren haalt ze weer weg */
const newborn = new Set<string>();
/** Naam, rollen en de rest van de lijn zelf, zolang je die bewerkt */
type Head = Pick<Line, "name" | "on" | "repeat" | "roles"> & { starts: string[] };
let head: Head | null = null;
/** Ingeklapte opdrachten, als lijn/opdracht. Blijft zo, ook na bewaren. */
const folded = new Set<string>();
/** Waarom iets niet bewaard is, bij de opdracht waar het om gaat ("" is de lijn zelf) */
let trouble: { at: string; text: string } | null = null;
/** De story die openstaat, in plaats van een lijn */
let tale: Story | null = null;
/** Wat er bij een team getypt is en nog niet bewaard */
const typed = new Map<string, { name: string; text: string }>();
/** Hetzelfde voor spullen */
const typedItems = new Map<string, Required<Omit<Item, "id">>>();
const ICONS = [..."💼🔑📁📜💌📷🎥📼💾💿🔦🔍🔭🎧🎤📻📡🔌🔋💣🧨🔪💉💊🧪🍸🍷🥃🚬💍💎💰💵🪙🎲🃏🎩🧤👔🎭📕📰📞📱💻⏰🧭🚗🚁⛵"];
/** De gebeurtenis die openstaat, in plaats van een lijn */
let moment: GameEvent | null = null;
/** Vanuit welke story je naar deze lijn ging */
let cameFrom: string | null = null;
let itemsOpen = false;
/** Zonder bewerken is een story of gebeurtenis alleen te lezen */
let editing = false;
let dirty = false;
/** Nog nooit bewaard, dus annuleren gooit hem weg */
let fresh = false;
let drawn = "";

export const editorBusy = () => editing || !!line && (!!head || drafts.size > 0);
const COLORS = 6;
const color = (line: Line, role: string) => `role c${line.roles.findIndex((r) => r.id === role) % COLORS}`;

const layout = h("div", { class: "editor" });
const listBox = h("div", { class: "column line-list" });
const page = h("div", { class: "column line-page" });
const phoneBox = h("div", { class: "column phone-column" });
layout.replaceChildren(listBox, page, phoneBox);
/** Deze stukken verversen tijdens het typen, zonder de velden aan te raken */
const status = h("span", { class: "small", role: "status" });
const story = h("ul", { class: "retold" });
const general = h("div", {});

const things = () => state.view!;
const savedStarts = (l: Line) => (state.view!.lines.find((x) => x.id === l.id)?.by ?? []).filter((b) => b.kind === "place").map((b) => b.from);
/** Waar deze lijn begint: tijdens het bewerken wat je koos, anders wat er bewaard is */
function starters(l: Line): Starter[] {
  const v = state.view!;
  const by = v.lines.find((x) => x.id === l.id)?.by ?? [];
  if (!head) return by;
  const names = new Map([...by.map((b): Option => [b.from, b.name]), ...sources(v)]);
  return [...head.starts.map((from) => ({ from, name: names.get(from) ?? "", kind: "place" as const })), ...by.filter((b) => b.kind !== "place")];
}
const retell = (l: Line) => tellLine(l, things(), starters(l).map((b) => b.name));
/** De stories waar deze lijn in zit, of straks in komt */
const storiesOf = (l: Line) => [...new Set([...state.view!.stories.filter((s) => s.lines.includes(l.id)).map((s) => s.id), ...(fresh && cameFrom ? [cameFrom] : [])])];

/** De lijn met wat er in de open opdrachten getypt is */
const typedLine = (): Line => ({ ...line!, tasks: line!.tasks.map((t) => drafts.get(t.id) ?? t) });
const headOf = (l: Line): Head => structuredClone({ name: l.name, on: l.on, repeat: l.repeat, roles: l.roles, starts: savedStarts(l) });
const headDirty = () => !!head && !same(head, headOf(line!));
const taskDirty = (id: string) => newborn.has(id) || (drafts.has(id) && !same(drafts.get(id), line!.tasks.find((t) => t.id === id)));
const lineDirty = () => !!line && (headDirty() || [...drafts.keys()].some(taskDirty));

/** De laatste stand van de server; wat openstaat om te bewerken blijft */
function sync() {
  if (!line || fresh) return;
  const now = state.view!.lines.find((l) => l.id === line!.id);
  if (now) line = bareLine(now);
  else if (lineDirty()) fresh = true;
  else closeLine();
}
function closeLine() {
  line = head = trouble = null;
  drafts.clear();
  newborn.clear();
}

/** Bewaren gaat een voor een, zodat elke stap verdergaat met wat de vorige bewaarde */
let queue = Promise.resolve();
function inTurn(job: (now: Line) => Promise<void>) {
  const { id } = line!;
  queue = queue.then(async () => {
    if (line?.id !== id || !state.view) return;
    sync();
    if (line) await job(line);
    if (!state.view) state.render();
    else linesTab(state.view);
  });
  return queue;
}
/** Stuurt de lijn op. Mislukt het, dan staat de reden bij wat je bewaarde. */
async function send(next: Line, from: string, starts?: string[]): Promise<boolean> {
  const ok = await act("saveLine", { line: next, ...(starts ? { starts } : {}), stories: storiesOf(next) }, true);
  trouble = ok ? null : { at: from, text: state.error };
  state.error = "";
  if (ok) {
    fresh = false;
    sync();
  }
  return ok;
}
/** Alleen deze opdracht. Wat er in andere kaarten getypt is, blijft daar staan en gaat niet mee. */
const saveTask = (id: string) => inTurn(async (now) => {
  const mine = drafts.get(id);
  if (!mine) return;
  const sent = JSON.stringify(mine);
  if (!await send({ ...now, tasks: now.tasks.map((t) => (t.id === id ? mine : t)) }, id)) return;
  newborn.delete(id);
  // Tijdens het bewaren doorgetypt? Dan blijft hij open.
  if (JSON.stringify(drafts.get(id)) === sent) drafts.delete(id);
});
const saveHead = () => inTurn(async (now) => {
  if (!head) return;
  const sent = JSON.stringify(head);
  const { starts, ...rest } = head;
  if (await send({ ...now, ...rest }, "", starts) && JSON.stringify(head) === sent) head = null;
});
/** Schuiven, toevoegen en weghalen: meteen bewaard, en ook gedaan in wat er openstaat (typed). Zo gaat getypte tekst niet mee en niet weg. */
const change = (from: string, how: (l: Line, typed: boolean) => void, after: (typed: Line) => void = () => {}) => inTurn(async (now) => {
  const next = structuredClone(now);
  how(next, false);
  if (fresh) line = next;
  else if (!await send(next, from)) return;
  const typed = structuredClone({ ...now, tasks: now.tasks.map((t) => drafts.get(t.id) ?? t) });
  how(typed, true);
  for (const id of [...drafts.keys()]) {
    const t = typed.tasks.find((x) => x.id === id);
    if (t) drafts.set(id, t);
    else drafts.delete(id);
  }
  after(typed);
});

const foldKey = (id: string) => `${line!.id}/${id}`;
function jump(id: string, focus = false) {
  folded.delete(foldKey(id));
  drawPage();
  const card = page.querySelector<HTMLElement>(`[data-task="${id}"]`);
  card?.scrollIntoView({ block: "start", behavior: "smooth" });
  card?.querySelector<HTMLElement>(focus ? ".title-field" : ".fold")?.focus({ preventScroll: true });
}
const full = () => line!.tasks.length >= MAX_TASKS;
/** Een opdracht erbij, direct onder een andere en open om te schrijven */
function addTask(after: string | null, task: Task, link: boolean, typed: Task = task) {
  if (full()) {
    trouble = { at: after ?? "", text: `Er passen hooguit ${MAX_TASKS} opdrachten in een lijn.` };
    return refreshText();
  }
  void change(after ?? "", (l, open) => putAfter(l, after, open ? typed : task, link), (open) => {
    drafts.set(task.id, open.tasks.find((t) => t.id === task.id)!);
    newborn.add(task.id);
  }).then(() => { if (drafts.has(task.id)) jump(task.id, true); });
}

function touch(redraw = false) {
  dirty = true;
  trouble = null;
  if (redraw) drawPage();
  else refreshText();
}

function stopEditing() {
  editing = dirty = fresh = false;
  state.error = "";
  drawn = "";
  state.render();
}
async function save() {
  // Een mislukte poging laat alles staan, met de reden erbij
  if (await (moment ? act("saveEvent", moment, true) : act("saveStory", tale!, true))) stopEditing();
  else if (state.view) refreshText();
  else state.render();
}
function cancel() {
  if (fresh && moment) moment = null;
  else if (fresh) tale = null;
  stopEditing();
}
function cancelHead() {
  if (fresh) {
    closeLine();
    tale = state.view!.stories.find((s) => s.id === cameFrom) ?? null;
    return stopEditing();
  }
  head = trouble = null;
  drawPage();
}
function cancelTask(id: string) {
  trouble = null;
  if (newborn.has(id)) return void change(id, (l) => removeTask(l, id), () => newborn.delete(id));
  drafts.delete(id);
  drawPage();
}
/** Eerst kiezen wat er met je wijzigingen gebeurt, dan pas ergens anders heen */
function mayLeave(): boolean {
  if (lineDirty()) {
    const id = headDirty() ? "" : [...drafts.keys()].find(taskDirty)!;
    trouble = { at: id, text: "Kies eerst Bewaar of Annuleer." };
    if (id) jump(id);
    else {
      refreshText();
      status.scrollIntoView({ block: "center" });
    }
    return false;
  }
  if (!editing || !dirty) return true;
  state.error = "Kies eerst Bewaar of Annuleer.";
  refreshText();
  status.scrollIntoView({ block: "center" });
  return false;
}
addEventListener("beforeunload", (e) => { if ((editing && dirty) || lineDirty()) e.preventDefault(); });

function tryOut(action: string, body: object) {
  showNewest();
  void act(action, body);
}

/** Alles wat uit de lijn volgt, maar waar je niet in typt */
function refreshText() {
  if (itemsOpen) return;
  const say = (el: Element, bad: string, unsaved: boolean) => {
    el.textContent = bad || (unsaved ? "Nog niet bewaard" : "");
    el.className = bad ? "status small bad" : "status small";
  };
  if (!line || tale || moment) return say(status, editing ? state.error : "", editing && dirty);
  const badAt = (id: string) => (trouble?.at === id ? trouble.text : "");
  say(status, badAt(""), headDirty());
  const v = state.view!;
  const now = typedLine();
  const problems = problemsOf({ cards: v.cards, spots: v.spots, items: v.items, lines: v.lines, teams: v.teams, happenings: v.happenings, game: null } as unknown as WorldState, now);
  story.replaceChildren(...retell(now).map((s) => h("li", {}, s)) as Node[]);
  const show = (box: Element, task: string | null) => box.replaceChildren(...problems.filter((p) => p.task === task).map((p) => h("p", { class: "todo-line" }, p.text, !!p.times && ` (${p.times} keer)`)) as Node[]);
  show(general, null);
  for (const card of page.querySelectorAll<HTMLElement>("[data-task]")) {
    const task = now.tasks.find((t) => t.id === card.dataset.task);
    if (!task) continue;
    say(card.querySelector(".status")!, badAt(task.id), taskDirty(task.id));
    const count = problems.filter((p) => p.task === task.id).reduce((n, p) => n + (p.times ?? 1), 0);
    card.querySelector(".todo-count")!.replaceChildren(...(count > 0 ? [todoMark(count)] : []));
    const todo = card.querySelector(".todo-lines");
    if (todo) show(todo, task.id);
    card.querySelector(".what")?.replaceChildren(...sentences(now, task) as Node[]);
  }
}

function sentences(line: Line, task: Task): HTMLElement[] {
  const step = (e: Effect): (Node | string)[] => {
    const s = tellStep(line, task, e, things());
    if (!s.to) return [s.text, " "];
    const to = line.tasks.findIndex((t) => t.id === s.to);
    return [s.text, h("button", { type: "button", class: "number-link", "aria-label": `Opdracht ${to + 1}, ${line.tasks[to]!.name || "zonder naam"}`, title: line.tasks[to]!.name, click: () => jump(s.to!) }, String(to + 1)), `${s.after} `];
  };
  return [h("p", {}, `${tellGoal(line, task, things())}.`), ...effectKeys(task).flatMap((key) => {
    const effects = task.then[key] ?? [];
    return effects.length === 0 ? [] : [h("p", { class: `outcome ${key === "failed" ? "failed" : key === "done" ? "done" : "choice"}` },
      h("strong", {}, `${keyLabel(line, task, key, things())}? `), ...effects.flatMap(step))];
  })];
}

// ---------- kleine bouwstenen ----------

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
const spotOptions = (): Option[] => state.view!.spots.filter((s) => !s.gone).map((s) => [s.id, s.name]);
const roleOptions = (line: Line): Option[] => line.roles.map((r) => [r.id, r.name || "Zonder naam"]);

const itemPick = (value: string, set: (v: string) => void, none: string | null) => anyItem(value, set, none, () => touch(true));

// ---------- één opdracht ----------

const DO: Option[] = [["start", "krijgt opdracht"], ["note", "krijgt een briefje"], ["give", "krijgt spullen"], ["take", "raakt spullen kwijt"],
  ["chip", "krijgt een fiche"], ["hint", "krijgt een hint"], ["line", "begint aan een lijn"], ["team", "komt bij een team"], ["event", "zet in gang"], ["close", "hoeft niet meer"]];

/** Wat iemand krijgt of kwijtraakt; hetzelfde bij een opdracht en bij een gebeurtenis */
const argField = (e: { do: EffectKind; arg: string }, stories: string[] = [], not = "") =>
  e.do === "give" || e.do === "take" ? itemPick(e.arg, (v) => { e.arg = v; }, null)
    : e.do === "line" ? linePick(e.arg, (v) => { e.arg = v; }, () => touch(true), stories, not)
    : e.do === "team" ? teamPick(e.arg, (v) => { e.arg = v; }, () => touch(true))
    : e.do === "note" ? field(e.arg, (v) => { e.arg = v; }, { placeholder: "Wat staat er in", maxlength: "400", class: "wide-field", "aria-label": "Briefje" }) : false;

function effectRow(line: Line, task: Task, key: string, e: Effect): HTMLElement {
  const list = task.then[key]!;
  const tasks: Option[] = [...line.tasks.flatMap((t, i): Option[] => (t === task ? [] : [[t.id, `${i + 1}. ${t.name || "Zonder naam"}`]])), ...(e.do === "start" ? [["+", "Nieuwe opdracht..."] as Option] : [])];
  const arg = e.do === "start" || e.do === "close" ? pick(e.arg, tasks, (v) => {
    if (v !== "+") { e.arg = v; return; }
    const next = newTask();
    if (!full()) e.arg = next.id;
    addTask(task.id, next, false);
  }, "Welke opdracht")
    : e.do === "event" ? eventPick(e.arg, (v) => { e.arg = v; }, () => touch(true)) : argField(e, storiesOf(line), line.id);
  const c = e.if?.[0];
  const { happenings } = state.view!;
  return h("div", { class: "effect" },
    pick(e.role, [...roleOptions(line), ["me", "Wie dit deed"], ["*", "Iedereen"]], (v) => { e.role = v; }, "Wie"),
    pick(e.do, DO, (v) => { e.do = v as EffectKind; e.arg = ""; }, "Wat"), arg,
    (happenings.length > 0 || !!c) && pick(c ? `${c.is}:${c.arg}` : "", [["", "altijd"], ...happenings.flatMap((x): Option[] => [[`event:${x.id}`, `na “${x.name}”`], [`noEvent:${x.id}`, `voor “${x.name}”`]])], (v) => {
      if (v) e.if = [{ is: v.slice(0, v.indexOf(":")) as "event", arg: v.slice(v.indexOf(":") + 1) }];
      else delete e.if;
    }, "Voor of na een gebeurtenis"),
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
      if (v === "choice" && task.options.length === 0) while (task.options.length < 2) task.options.push({ id: id("o"), text: "" });
    }, "Hoe antwoord je"),
    ...(task.ask === "choice" ? [
      ...task.options.map((o, i) => h("div", { class: "effect" }, field(o.text, (v) => { o.text = v; }, { placeholder: `Keuze ${i + 1}`, maxlength: "60", class: "wide-field", "aria-label": `Keuze ${i + 1}` }),
        task.options.length > 1 && h("button", { type: "button", class: "remove", "aria-label": "Haal weg", click: () => { task.options.splice(i, 1); touch(true); } }, "×"))),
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
    if (g === "answer" && task.ask === "choice" && task.options.length === 0) while (task.options.length < 2) task.options.push({ id: id("o"), text: "" });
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
    // Bij één knop is de keuze hetzelfde als "Daarna"
    ...effectKeys(task).filter((key) => !oneChoice(task) || key === "done" || key === "failed" || !!task.then[key]?.length).map((key) => outcomeBox(line, task, key)),
    confirmButton("Verwijder deze opdracht", "Zeker weten?", () => void change(task.id, (l) => removeTask(l, task.id), () => { drafts.delete(task.id); newborn.delete(task.id); }), "small-button quiet"));
}

const MAX_TEXT = 500;

/** line: met wat er getypt is. Alleen een opdracht in drafts is te bewerken. */
function taskCard(v: AdminView, line: Line, task: Task, i: number): HTMLElement {
  const { id: key } = task;
  const doer = roleOf(line, task);
  const player = v.game?.players.find((p) => p.id === currentPlayer());
  const editing = drafts.has(key);
  const shut = folded.has(foldKey(key));
  const name = task.name || "Zonder naam";
  const title = editing && !shut ? field(task.name, (x) => { task.name = x; }, { placeholder: "Naam van de opdracht", maxlength: "60", class: "title-field", "aria-label": "Naam van de opdracht" }) : h("h3", {}, name);
  const top = h("div", { class: "card-head" },
    h("button", { type: "button", class: "remove fold", "aria-expanded": shut ? "false" : "true", "aria-label": `Opdracht ${i + 1} ${shut ? "uitklappen" : "inklappen"}`, click: () => {
      if (shut) folded.delete(foldKey(key));
      else folded.add(foldKey(key));
      drawPage();
    } }, shut ? "▸" : "▾"),
    h("b", { class: "number-mark" }, String(i + 1)), title, h("span", { class: "todo-count" }), h("span", { class: "status small", role: "status" }),
    ...(shut ? [] : editing ? [cancelButton(() => taskDirty(key), () => cancelTask(key)), button("Bewaar", () => void saveTask(key), "")]
      : [button("Bewerk", () => { drafts.set(key, structuredClone(task)); drawPage(); }, "quiet")]));
  const card = (...rest: (HTMLElement | false)[]) => h("article", { class: `task-card ${doer ? color(line, doer) : ""}`, "data-task": key }, top, ...rest);
  if (shut) return card();
  const last = i === line.tasks.length - 1;
  const move = (label: string, sign: string, up: string, off: boolean) => h("button", { type: "button", class: "small-button quiet", "aria-label": label, title: label, disabled: off, click: () => void change(key, (l) => moveUp(l, up)) }, sign);
  const tools = h("div", { class: "buttons card-tools" },
    !last && button("+ Volgende opdracht", () => addTask(key, newTask(), true)),
    move("Naar boven", "↑", key, i === 0), move("Naar beneden", "↓", line.tasks[i + 1]?.id ?? "", last),
    button("Kopieer", () => {
      const copy = newTask().id;
      addTask(key, copyOf(currentTask(key), copy), true, copyOf(task, copy));
    }),
    !editing && !!player && button(`Geef aan ${player.name}`, () => tryOut("giveTask", { id: line.id, task: key, player: player.id })));
  const who = h("div", { class: "who-line" }, tellBegin(line, task, things()));
  if (!editing) return card(who, h("div", { class: "paper" }, h("p", { class: "story" }, task.text)), h("div", { class: "todo-lines" }), h("div", { class: "what" }), tools);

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
  return card(who, h("div", { class: "paper" }, text,
    h("div", { class: "inserts" }, ...line.roles.filter((r) => r.name).map((r) => button(`+ ${r.name}`, () => insert(r.name), "chip")), spots)),
    h("div", { class: "todo-lines" }), settings(line, task), tools);
}
/** Zoals hij bewaard is */
const currentTask = (id: string) => line!.tasks.find((t) => t.id === id)!;

// ---------- één lijn ----------

const PICK: Option[] = [["random", "willekeurige speler"], ["scan", "is wie gescand wordt"], ["finder", "is wie iets vindt"]];

function readAloud() {
  speechSynthesis.cancel();
  const say = new SpeechSynthesisUtterance(retell(typedLine()).join(" "));
  say.lang = "nl-NL";
  speechSynthesis.speak(say);
}

/** Verwijst ergens in de lijn nog iets naar deze rol? */
const roleUsed = (line: Line, role: string) => line.tasks.some((t) => t.begin?.role === role || t.scans.some((s) => s.by === role || s.what.endsWith(`:${role}`))
  || (t.ask === "who" && t.right === role) || Object.values(t.then).flat().some((e) => e.role === role));

/** Wie of wat de lijn start. De lijn zelf hoeft dat niet te weten. */
function startRow(v: AdminView, line: Line): HTMLElement {
  const by = starters(line);
  const more = h("select", { class: "chip", "aria-label": "Laat de lijn ergens beginnen", change: () => { head!.starts.push(more.value); touch(true); } },
    h("option", { value: "" }, "+ start"), ...sources(v).filter(([from]) => !head?.starts.includes(from)).map(([from, name]) => h("option", { value: from }, name)));
  const chip = (b: (typeof by)[number]) => {
    if (b.kind !== "place") return head ? h("span", { class: "chip" }, b.name) : button(b.name, () => (b.kind === "line" ? open(v.lines.find((l) => l.id === b.from)!) : openEvent(v.happenings.find((x) => x.id === b.from)!)), "chip");
    return h("span", { class: "chip" }, b.name, !!head && h("button", { type: "button", class: "remove", "aria-label": `Niet meer bij ${b.name}`, click: () => { head!.starts = head!.starts.filter((s) => s !== b.from); touch(true); } }, "×"));
  };
  return h("div", { class: "starters" }, h("span", {}, "Wordt gestart door:"), ...by.map(chip), by.length === 0 && !head && h("span", { class: "small" }, "nog niets"), !!head && more);
}

/** De regels uit andere tabbladen die bepalen wanneer deze lijn begint */
function startConds(v: AdminView, line: Line): string[] {
  const all = [...Object.values(v.fixed).flat(), ...v.cards.flatMap((c) => c.offers ?? []), ...v.spots.flatMap((s) => s.starts ?? [])];
  return [...new Set(all.filter((o) => o.get === "line" && o.arg === line.id).map((o) => tellConds(v, o.if)).filter(Boolean))];
}

/** Hoeveel er nog ingevuld moet worden */
const countOf = (l: AdminView["lines"][number]) => l.problems.reduce((n, p) => n + (p.times ?? 1), 0);
const todoMark = (n: number) => h("b", { class: "todo-mark", title: `Nog ${n} in te vullen`, "aria-label": `Nog ${n} in te vullen` }, `! ${n}`);

// ---------- één gebeurtenis ----------

const whoName = (v: AdminView, who: string) => (who === "*" ? "Iedereen" : who === "me" ? "Wie hem aanzet" : `Team ${v.teams.find((t) => `team:${t.id}` === who)?.name ?? "..."}`);
const EVENT_ROWS: [EventDo, string][] = [["note", "krijgt een bericht"], ["line", "begint aan een lijn"], ["give", "krijgt spullen"], ["take", "raakt spullen kwijt"], ["team", "komt bij een team"], ["chip", "krijgt een fiche"], ["hint", "krijgt een hint"]];

function eventPage(v: AdminView, e: GameEvent): (Node | false)[] {
  if (editing) {
    const time = h("input", { type: "time", value: e.time, "aria-label": "Tijd", input: () => { e.time = time.value; e.zone = Intl.DateTimeFormat().resolvedOptions().timeZone; touch(); } });
    const row = (x: GameEvent["then"][number]) => h("div", { class: "effect" },
      pick(x.who, [["*", "Iedereen"], ...v.teams.map((t): Option => [`team:${t.id}`, `Team ${t.name}`]), ["me", "Wie hem aanzet"]], (w) => { x.who = w; }, "Wie"),
      pick(x.do, EVENT_ROWS, (d) => { x.do = d as EventDo; x.arg = ""; }, "Wat"), argField(x),
      h("button", { type: "button", class: "remove", "aria-label": "Haal weg", click: () => { e.then.splice(e.then.indexOf(x), 1); touch(true); } }, "×"));
    return [
      h("div", { class: "edit-bar" }, button("Bewaar", () => void save(), ""), cancelButton(() => dirty, cancel), status),
      h("div", { class: "line-head" }, field(e.name, (x) => { e.name = x; }, { placeholder: "Bijv. De bom ontploft", maxlength: "60", class: "title-field", "aria-label": "Naam van de gebeurtenis" })),
      h("div", { class: "effect" }, h("span", {}, "Gebeurt vanzelf om"), time, h("span", { class: "small" }, "Leeg is niet vanzelf.")),
      h("h3", {}, "Wat gebeurt er meteen?"),
      ...e.then.map(row),
      e.then.length < 12 && h("div", {}, button("Voeg iets toe", () => { e.then.push({ who: "*", do: "note", arg: "" }); touch(true); }, "quiet")),
    ];
  }
  const now = v.happenings.find((x) => x.id === e.id)!;
  const { by, lines, places } = linksOf(v, e.id);
  const chips = (list: { id: string }[]) => list.map(({ id: x }) => { const l = v.lines.find((y) => y.id === x)!; return button(l.name || "Zonder naam", () => open(l), "chip"); });
  const tell = (x: GameEvent["then"][number]) => `${whoName(v, x.who)} ${EVENT_ROWS.find(([d]) => d === x.do)![1]}`
    + (x.do === "note" ? `: “${x.arg}”` : x.arg ? endDot(`: ${[...v.items, ...v.lines, ...v.teams].find((y) => y.id === x.arg)?.name ?? "..."}`) : ".");
  return [
    h("div", { class: "line-head" }, h("h2", {}, e.name), button("Bewerk", () => { editing = true; dirty = false; state.error = ""; drawn = ""; state.render(); }, "")),
    h("p", {}, now.happenedAt ? `Gebeurd om ${clock(now.happenedAt)}.` : "Nog niet gebeurd."),
    ...eventProblems(v, e).map((p) => h("p", { class: "todo-line" }, p)),
    h("h3", {}, "Wat zet hem aan?"),
    h("div", { class: "starters" }, h("span", { class: "chip" }, "Regie"), !!e.time && h("span", { class: "chip" }, e.time), ...chips(by)),
    h("h3", {}, "Wat gebeurt er meteen?"),
    ...(e.then.length > 0 ? e.then.map((x) => h("p", {}, tell(x))) : [h("p", {}, "Niets. Het gaat stil.")]),
    h("h3", {}, "Wat is er daarna anders?"),
    lines.length + places.length > 0 ? h("div", { class: "starters" }, ...chips(lines), ...places.map((p) => h("span", { class: "chip" }, p.name)))
      : h("p", {}, "Nog niets. Kies hem als voorwaarde bij een locatie of een opdracht."),
    h("div", { class: "buttons" }, !!v.game && eventButton(now, "quiet"),
      confirmButton("Verwijder", "Zeker weten?", () => void act("deleteEvent", { id: e.id }), "quiet")),
  ];
}
function openEvent(e: GameEvent, isNew = false) {
  if (!mayLeave()) return;
  itemsOpen = false;
  closeLine();
  tale = null;
  moment = structuredClone(e);
  editing = fresh = isNew;
  dirty = false;
  state.error = "";
  drawn = "";
  state.render();
  scrollTo({ top: 0 });
}

// ---------- één story ----------

const lineBadge = (v: AdminView, id: string) => {
  const p = v.game?.players.find((x) => x.id === currentPlayer());
  return p?.finished.includes(id) ? `${p.name}: klaar` : p?.began.includes(id) ? `${p.name}: bezig` : "";
};

function storyPage(v: AdminView, s: Story): (Node | false)[] {
  const line = (x: string) => v.lines.find((l) => l.id === x);
  if (editing) {
    const swap = (i: number, j: number) => { [s.lines[i], s.lines[j]] = [s.lines[j]!, s.lines[i]!]; touch(true); };
    const more = h("select", { "aria-label": "Lijn erbij", change: () => { s.lines.push(more.value); touch(true); } },
      h("option", { value: "" }, "+ Lijn erbij"), ...v.lines.filter((l) => !s.lines.includes(l.id)).map((l) => h("option", { value: l.id }, l.name || "Zonder naam")));
    return [
      h("div", { class: "edit-bar" }, button("Bewaar", () => void save(), ""), cancelButton(() => dirty, cancel), status),
      h("div", { class: "line-head" }, field(s.name, (x) => { s.name = x; }, { placeholder: "Naam van de story", maxlength: "60", class: "title-field", "aria-label": "Naam van de story" })),
      ...s.lines.map((x, i) => h("div", { class: "story-row" }, h("strong", {}, line(x)?.name || "Zonder naam"),
        i > 0 && h("button", { type: "button", class: "remove", "aria-label": "Naar boven", click: () => swap(i, i - 1) }, "↑"),
        h("button", { type: "button", class: "remove", "aria-label": "Haal uit de story", click: () => { s.lines.splice(i, 1); touch(true); } }, "×"))),
      h("div", {}, more),
      h("p", { class: "small" }, "Een lijn mag in meer stories zitten."),
    ];
  }
  const card = (x: string) => {
    const l = line(x)!;
    const badge = lineBadge(v, x);
    const by = l.by.map((b) => b.name);
    return h("button", { type: "button", class: `story-line ${l.on ? "" : "off"}`, click: () => { cameFrom = s.id; open(l); } },
      h("span", { class: "small" }, by.length > 0 ? `Start: ${by.join(", ")}` : "Nog geen start"),
      h("strong", {}, l.name || "Zonder naam"),
      h("ul", {}, ...l.tasks.map((t) => h("li", {}, t.name || "Zonder naam"))),
      l.problems.length > 0 && todoMark(countOf(l)), !l.on && h("span", { class: "small" }, "Doet niet mee"),
      badge && h("span", { class: "badge" }, badge));
  };
  const layers = layersOf(v, s.lines.filter(line));
  return [
    h("div", { class: "line-head" }, h("h2", {}, s.name), button("Bewerk", () => { editing = true; dirty = false; state.error = ""; drawn = ""; state.render(); }, "")),
    layers.length === 0 && h("p", {}, "Nog leeg. Maak een lijn, of kies er een met Bewerk."),
    ...layers.flatMap((ids, i): HTMLElement[] => [...(i > 0 ? [h("div", { class: "arrow", "aria-hidden": "true" }, "↓")] : []), h("div", { class: "story-layer" }, ...ids.map(card))]),
    h("div", { class: "buttons" }, button("Nieuwe lijn in deze story", () => { if (mayLeave()) { cameFrom = s.id; open(newLine(), true); } }, "quiet"),
      confirmButton("Verwijder de story", "De lijnen blijven. Zeker weten?", () => { tale = null; void act("deleteStory", { id: s.id }); }, "quiet")),
  ];
}
function openStory(s: Story, isNew = false) {
  if (!mayLeave()) return;
  itemsOpen = false;
  closeLine();
  moment = null;
  tale = structuredClone(s);
  editing = fresh = isNew;
  dirty = false;
  state.error = "";
  drawn = "";
  state.render();
  scrollTo({ top: 0 });
}

/** Tekent de bladzijde opnieuw. Waar je bezig was, blijf je: zelfde veld, zelfde plek op het scherm. */
function drawPage() {
  const active = document.activeElement as HTMLElement | null;
  const box = active && page.contains(active) ? active.closest<HTMLElement>("[data-task], [data-head]") : null;
  const nodes = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("input, textarea, select, button")];
  const spot = box && { task: box.dataset.task, i: nodes(box).indexOf(active!), top: box.getBoundingClientRect().top };
  const field = active as HTMLTextAreaElement | null;
  const typing = !!spot && !!active?.matches("textarea, input:not([type=checkbox], [type=number], [type=time])");
  const caret = typing ? [field!.selectionStart, field!.selectionEnd] : null;
  fillPage();
  if (!spot || !line) return;
  const now = page.querySelector<HTMLElement>(spot.task ? `[data-task="${spot.task}"]` : "[data-head]");
  if (!now) return;
  scrollBy({ top: now.getBoundingClientRect().top - spot.top, behavior: "instant" });
  const el = nodes(now)[spot.i];
  const label = (x: HTMLElement) => x.tagName + (x.getAttribute("aria-label") ?? x.textContent);
  if (!el || label(el) !== label(active!)) return;
  el.focus({ preventScroll: true });
  if (caret && el.matches("textarea, input:not([type=checkbox], [type=number], [type=time])")) (el as HTMLTextAreaElement).setSelectionRange(caret[0]!, caret[1]!);
}

function headPage(v: AdminView, line: Line): HTMLElement {
  const saved = line;
  if (!head) return h("section", { class: "line-top", "data-head": "" },
    h("div", { class: "line-head" }, h("h2", {}, line.name || "Zonder naam"), button("Bewerk", () => { head = headOf(saved); drawPage(); }, "quiet")),
    startRow(v, line),
    h("p", { class: "small" }, [...startConds(v, line), line.on ? "" : "Deze lijn doet nu niet mee.", line.repeat ? "Meer spelers kunnen hem doen." : "Hij komt één keer per avond."].filter(Boolean).join(" ")),
    h("div", { class: "roles" }, ...line.roles.map((r, i) => h("div", { class: color(line, r.id) }, h("strong", {}, r.name),
      h("span", { class: "small" }, i === 0 ? "begint" : PICK.find(([k]) => k === r.pick)![1])))));
  const mine = head;
  const used = (role: string) => roleUsed(line, role) || roleUsed(typedLine(), role);
  return h("section", { class: "line-top", "data-head": "" },
    h("div", { class: "edit-bar" }, button("Bewaar", () => void saveHead(), ""), cancelButton(() => (fresh ? lineDirty() : headDirty()), cancelHead), status),
    h("div", { class: "line-head" },
      field(mine.name, (x) => { mine.name = x; }, { placeholder: "Naam van de lijn", maxlength: "60", class: "title-field", "aria-label": "Naam van de lijn" })),
    startRow(v, line),
    h("div", { class: "effect" }, check("Doet mee", mine.on, (x) => { mine.on = x; }), check("Mag vaker op een avond", mine.repeat, (x) => { mine.repeat = x; })),
    h("div", { class: "roles" }, ...mine.roles.map((r, i) => h("div", { class: `role c${i % COLORS}` },
      field(r.name, (x) => { r.name = x; }, { placeholder: "Naam van de rol", maxlength: "30", "aria-label": "Naam van de rol" }),
      i === 0 ? h("span", { class: "small" }, "begint") : pick(r.pick, PICK, (x) => { r.pick = x as RolePick; }, "Wie wordt dit"),
      i > 0 && !used(r.id) && h("button", { type: "button", class: "remove", "aria-label": "Haal deze rol weg", click: () => {
        if (!used(r.id)) mine.roles.splice(i, 1);
        touch(true);
      } }, "×"))),
      mine.roles.length < 12 && button("+ Rol", () => { mine.roles.push({ id: id("r"), name: `Speler ${mine.roles.length + 1}`, pick: "random" }); touch(true); })));
}

function fillPage() {
  const v = state.view!;
  if (itemsOpen) return page.replaceChildren(...itemsPage(v) as Node[]);
  if (moment) {
    page.replaceChildren(...some<Node>(...eventPage(v, moment)));
    return refreshText();
  }
  if (tale) {
    page.replaceChildren(...some<Node>(...storyPage(v, tale)));
    return refreshText();
  }
  sync();
  if (!line) return page.replaceChildren(h("section", { class: "panel" }, h("h2", {}, "Kies een lijn"), h("p", {}, "Of maak er zelf een.")) as Node);
  const saved = line;
  const now = typedLine();
  const player = currentPlayer();
  const back = v.stories.find((s) => s.id === cameFrom && s.lines.includes(saved.id));
  const next = [...new Set(leadsTo(saved))].flatMap((x) => v.lines.find((l) => l.id === x) ?? []);
  const wasOpen = !!story.closest("details")?.open;
  const short = h("details", { class: "panel", open: wasOpen }, h("summary", {}, h("strong", {}, "De lijn in het kort")), story,
    "speechSynthesis" in window && button("Lees voor", readAloud));
  const foldAll = (shut: boolean) => () => {
    for (const t of saved.tasks) if (shut) folded.add(foldKey(t.id)); else folded.delete(foldKey(t.id));
    drawPage();
  };
  page.replaceChildren(...some<Node>(
    back && h("div", {}, button(`‹ ${back.name}`, () => openStory(back))),
    headPage(v, saved), general, short,
    saved.tasks.length > 1 && h("div", { class: "buttons" }, button("Alles inklappen", foldAll(true)), button("Alles uitklappen", foldAll(false))),
    ...now.tasks.map((t, i) => taskCard(v, now, t, i)),
    h("div", {}, button("+ Volgende opdracht", () => {
      const last = line!.tasks.at(-1);
      const first = newTask();
      if (!last) first.begin = { role: line!.roles[0]!.id, kind: "start", minutes: 0, spot: "", item: "" };
      addTask(last?.id ?? null, first, true);
    }, "")),
    next.length > 0 && h("div", { class: "starters" }, h("span", {}, "Gaat verder in:"), ...next.map((l) => button(l.name || "Zonder naam", () => open(l), "chip"))),
    !fresh && h("div", { class: "buttons" },
      !!v.game && !!player && button("Start de hele lijn", () => tryOut("startLine", { id: saved.id, player }), "quiet"),
      button("Maak een kopie", () => open({ ...structuredClone(saved), id: id("l"), name: `${saved.name} kopie`.slice(0, 60), on: false }, true), "quiet"),
      confirmButton("Verwijder de lijn", "Zeker weten?", () => { closeLine(); void act("deleteLine", { id: saved.id }); }, "quiet"))));
  refreshText();
}

function open(next: Line, isNew = false) {
  if (!mayLeave()) return;
  itemsOpen = false;
  tale = moment = null;
  closeLine();
  line = structuredClone(next);
  editing = dirty = false;
  fresh = isNew;
  if (isNew) {
    head = headOf(line);
    // Een nieuwe lijn begint met één lege opdracht, meteen open
    if (line.tasks.length === 1) drafts.set(line.tasks[0]!.id, structuredClone(line.tasks[0]!));
  }
  state.error = "";
  drawn = "";
  state.render();
  scrollTo({ top: 0 });
}

function itemsPage(v: AdminView): HTMLElement[] {
  const form = (i: Item | null) => {
    const key = i?.id ?? "";
    const now = typedItems.get(key) ?? { name: i?.name ?? "", text: i?.text ?? "", icon: i?.icon ?? "", use: i?.use ?? "", hidden: !!i?.hidden, steal: !!i?.steal };
    const keep = () => { typedItems.set(key, { name: name.value, text: text.value, icon: icon.value, use: use.value, hidden: hidden.checked, steal: steal.checked }); };
    const name = h("input", { value: now.name, maxlength: "60", required: true, input: keep });
    const text = h("input", { value: now.text, maxlength: "300", placeholder: "Mag leeg blijven", input: keep });
    const use = h("input", { value: now.use, maxlength: "300", placeholder: "Mag leeg blijven", input: keep });
    const hidden = h("input", { type: "checkbox", checked: now.hidden, change: keep });
    const steal = h("input", { type: "checkbox", checked: now.steal, change: keep });
    const icon = h("input", { value: now.icon, maxlength: "40", class: "emoji", placeholder: "📦", input: () => { keep(); show(); } });
    const signs = ICONS.map((x) => h("button", { type: "button", "aria-label": x, click: () => { icon.value = icon.value === x ? "" : x; keep(); show(); } }, x));
    const show = () => { for (const b of signs) b.setAttribute("aria-pressed", b.textContent === icon.value ? "true" : "false"); };
    show();
    const send = async () => {
      const sent = { name: name.value, text: text.value, icon: icon.value, use: use.value, hidden: hidden.checked, steal: steal.checked };
      if (await act("saveItem", { id: i?.id ?? id("i"), ...sent }, true) && same(typedItems.get(key) ?? sent, sent)) typedItems.delete(key);
      state.render();
    };
    return h("form", { submit: (e) => { e.preventDefault(); void send(); } },
      h("label", {}, "Naam", name), h("label", {}, "Plaatje", icon), h("div", { class: "emoji-list" }, ...signs),
      h("label", {}, "Uitleg", text), h("label", {}, "Wat kun je ermee?", use),
      h("label", { class: "check" }, hidden, "De drager weet het niet"),
      h("label", { class: "check" }, steal, "Te stelen (stelen zit nog niet in het spel)"),
      h("div", { class: "buttons" }, h("button", { type: "submit", class: "quiet" }, i ? "Bewaar" : "Voeg toe"),
        i && confirmButton("Verwijder", "Zeker weten?", () => { typedItems.delete(key); void act("deleteItem", { id: i.id }); })));
  };
  const team = (t: Team | null) => {
    const key = t?.id ?? "";
    const now = typed.get(key) ?? { name: t?.name ?? "", text: t?.text ?? "" };
    const keep = () => { typed.set(key, { name: name.value, text: about.value }); };
    const name = h("input", { value: now.name, maxlength: "40", required: true, input: keep });
    const about = h("textarea", { rows: "4", maxlength: "1000", placeholder: "De hele naam, en wat je verder wilt vertellen", input: keep });
    about.value = now.text;
    const send = async () => {
      if (await act("saveTeam", { id: t?.id ?? id("m"), name: name.value, text: about.value }, true)) typed.delete(key);
      state.render();
    };
    return h("form", { submit: (e) => { e.preventDefault(); void send(); } }, h("label", {}, "Naam", name),
      h("label", {}, "Uitleg", about), h("p", { class: "small" }, "Alleen wie bij dit team hoort, kan dit lezen."),
      h("div", { class: "buttons" }, h("button", { type: "submit", class: "quiet" }, t ? "Bewaar" : "Voeg toe"),
        t && confirmButton("Verwijder", "Zeker weten?", () => void act("deleteTeam", { id: t.id }))));
  };
  return [h("h2", {}, "Teams"), h("details", { class: "panel", open: typed.has("") }, h("summary", {}, h("strong", {}, "Nieuw team")), team(null)),
    ...v.teams.map((t) => h("details", { class: "panel", open: typed.has(t.id) }, h("summary", {}, h("strong", {}, t.name)), team(t))),
    h("h2", {}, "Spullen"), h("details", { class: "panel", open: typedItems.has("") }, h("summary", {}, h("strong", {}, "Iets nieuws")), form(null)),
    ...v.items.map((i) => h("details", { class: "panel", open: typedItems.has(i.id) }, h("summary", {}, `${i.icon ?? "📦"} `, h("strong", {}, i.name), h("span", { class: "small" }, some(i.hidden && " geheim", i.steal && " te stelen").join(","))), form(i)))];
}

function loadFile() {
  const input = h("input", { type: "file", accept: ".json,application/json", change: async () => {
    let file: unknown = null;
    try { file = JSON.parse(await input.files![0]!.text()); } catch { /* de server zegt wat er mis is */ }
    // Wat openstaat kan net vervangen zijn
    if (await act("importLines", { file }, true)) { closeLine(); tale = moment = null; editing = dirty = fresh = false; drawn = ""; }
    state.render();
  } });
  if (mayLeave()) input.click();
}

/** Zonder wat beheer er alleen bij laat zien */
const bareLine = ({ by: ____, problems: _, players: __, played: ___, ...line }: AdminView["lines"][number]): Line => structuredClone(line);

function saveFile(v: AdminView) {
  const lines = v.lines.map(bareLine);
  // Een plek heeft overal dezelfde naam; de code van een kaartje geldt alleen hier
  const spotOf = (code: string) => v.spots.find((s) => s.now === code)?.id ?? code;
  const starts = [...Object.entries(v.fixed), ...v.cards.map((c) => [spotOf(c.code), c.offers ?? []] as const), ...v.spots.map((s) => [s.id, s.starts ?? []] as const)]
    .flatMap(([from, offers]) => offers.filter((o) => o.get === "line").map((offer) => ({ from, offer })));
  const spots = v.spots.filter((s) => s.used.length > 0).map((s) => ({ id: s.id, name: s.name, was: s.was }));
  const url = URL.createObjectURL(new Blob([JSON.stringify({ items: v.items, teams: v.teams, spots, lines, starts, stories: v.stories, happenings: v.happenings.map(({ at: _, happenedAt: __, ...e }) => e) }, null, 1)], { type: "application/json" }));
  h("a", { href: url, download: "lijnen.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function drawList(v: AdminView) {
  const row = (l: AdminView["lines"][number], from: string | null = null) => h("button", { type: "button", class: `line-row counted ${l.on ? "" : "off"}`, "aria-pressed": line?.id === l.id && !itemsOpen && !tale && !moment && (from === null || cameFrom === from || !v.stories.some((s) => s.id === cameFrom && s.lines.includes(l.id))) ? "true" : "false",
    click: () => { if (mayLeave()) { cameFrom = from; open(l); } } }, h("strong", {}, l.name || "Zonder naam"),
    l.problems.length > 0 && todoMark(countOf(l)),
    h("span", {}, l.on ? `vanaf ${l.players} ${l.players === 1 ? "speler" : "spelers"}` : "doet niet mee"));
  const story = (s: Story) => h("section", { class: "group" },
    h("button", { type: "button", class: "line-row story", "aria-pressed": tale?.id === s.id && !itemsOpen ? "true" : "false", click: () => openStory(s) }, h("strong", {}, s.name)),
    ...s.lines.flatMap((x) => v.lines.find((l) => l.id === x) ?? []).map((l) => row(l, s.id)));
  const loose = v.lines.filter((l) => !v.stories.some((s) => s.lines.includes(l.id)));
  listBox.replaceChildren(...some<Node>(
    button("Nieuwe lijn", () => { if (mayLeave()) { cameFrom = null; open(newLine(), true); } }, ""),
    button("Nieuwe story", () => openStory({ id: id("v"), name: "", lines: [] }, true), "quiet"),
    ...v.stories.map(story),
    loose.length > 0 && h("section", { class: "group" }, v.stories.length > 0 && h("h3", {}, "Zonder story"), ...loose.map((l) => row(l))),
    h("section", { class: "group" }, h("h3", {}, "Gebeurtenissen"), ...v.happenings.map((e) => h("button", {
      type: "button", class: "line-row counted", "aria-pressed": moment?.id === e.id && !itemsOpen ? "true" : "false", click: () => openEvent(e),
    }, h("strong", {}, e.name), eventProblems(v, e).length > 0 && todoMark(eventProblems(v, e).length), h("span", {}, e.happenedAt ? "gebeurd" : e.time ? `om ${e.time}` : "nog niet gebeurd"))),
      button("Nieuwe gebeurtenis", () => openEvent(newEvent(), true))),
    h("button", { type: "button", class: "line-row", "aria-pressed": itemsOpen ? "true" : "false", click: () => {
      if (!mayLeave()) return;
      closeLine();
      tale = moment = null;
      editing = dirty = fresh = false;
      itemsOpen = true;
      drawn = "";
      state.render();
    } }, h("strong", {}, "Spullen en teams"), h("span", {}, `${v.items.length} spullen, ${v.teams.length} ${v.teams.length === 1 ? "team" : "teams"}`)),
    button("Laad lijnen uit een bestand", loadFile), v.lines.length > 0 && button("Bewaar alles als bestand", () => saveFile(v))));
}

export function linesTab(v: AdminView): HTMLElement {
  // Buiten het bewerken toont dit altijd de laatste stand
  sync();
  if (tale && !editing) tale = structuredClone(v.stories.find((s) => s.id === tale!.id) ?? null);
  if (moment && !editing) {
    const now = v.happenings.find((e) => e.id === moment!.id);
    moment = now ? structuredClone(now) : null;
  }
  if (!line && !tale && !moment && !itemsOpen) {
    if (v.stories[0]) tale = structuredClone(v.stories[0]);
    else if (v.lines[0]) line = bareLine(v.lines[0]);
  }
  drawList(v);
  const players = v.game?.players ?? [];
  if (players.length > 0) {
    updatePhone(v);
    if (phone.parentElement !== phoneBox) phoneBox.replaceChildren(h("h2", {}, "Probeer het uit"), h("div", {}), phone);
    phoneBox.children[1]!.replaceChildren(playerPicker(v));
  } else phoneBox.replaceChildren(h("section", { class: "panel" }, h("p", {}, "Wil je opdrachten uitproberen? Zet bij Regie eerst een spel klaar.")) as Node);
  // De velden alleen opnieuw tekenen als er iets anders openstaat
  const now = JSON.stringify([line?.id, editing || line?.rev, line && [[...drafts.keys()], line.tasks.map((t) => t.id), !head, trouble], itemsOpen, currentPlayer(), players.map((p) => p.name), v.spots.map((s) => s.name), v.items.length,
    itemsOpen && [v.items, v.teams], editing ? [tale?.id, moment?.id] : [tale, moment, v.happenings, v.stories, v.lines.map((l) => [l.id, l.rev, l.by]), v.fixed, v.cards.map((c) => c.offers), tale && players.map((p) => [p.finished, p.began])]]);
  if (now !== drawn) { drawn = now; drawPage(); }
  else refreshText();
  return layout;
}
