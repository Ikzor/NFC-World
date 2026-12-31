// Vertelt een lijn na in gewone zinnen, voor in de editor en om voor te lezen.
import { CONDS, type Cond } from "./content";
import { effectKeys, type Effect, type Item, type Line, type Scan, type Spot, type Task } from "./lines";

type Named = { id: string; name: string }[];
type Things = { items: Item[]; spots: Pick<Spot, "id" | "name">[]; lines?: Named; teams?: Named; happenings?: Named };
const low = (s: string) => s.replace(/^(De|Het|Een) /, (x) => x.toLowerCase());
const role = (line: Line, id: string) => line.roles.find((r) => r.id === id)?.name || "iemand";
const spot = (t: Things, id: string) => low(t.spots.find((s) => s.id === id)?.name ?? "een plek");
const item = (t: Things, id: string) => low(t.items.find((i) => i.id === id)?.name ?? "spullen");
const taskName = (line: Line, id: string) => `“${line.tasks.find((t) => t.id === id)?.name || "een opdracht"}”`;

/** Welke rol deze opdracht krijgt; "" als dat nog niemand is */
export function roleOf(line: Line, task: Task): string {
  if (task.begin) return task.begin.role;
  for (const t of line.tasks) for (const e of Object.values(t.then).flat())
    if (e.do === "start" && e.arg === task.id) {
      if (e.role !== "me" && e.role !== "*") return e.role;
      if (t !== task && t.begin) return t.begin.role;
      const via = line.tasks.flatMap((x) => Object.values(x.then).flat()).find((x) => x.do === "start" && x.arg === t.id && x.role !== "me" && x.role !== "*");
      return via?.role ?? line.roles[0]?.id ?? "";
    }
  return "";
}

export function tellScan(line: Line, s: Scan, t: Things, doer: string): string {
  const [kind, id] = [s.what.slice(0, s.what.indexOf(":")), s.what.slice(s.what.indexOf(":") + 1)];
  const what = kind === "spot" ? spot(t, id) : kind === "id" ? `de ID-kaart van ${role(line, id)}` : kind === "any" ? "de ID-kaart van een ander" : "iets";
  return `${role(line, s.by || doer)} scant ${what}`;
}

const eventName = (t: Things, id: string) => `“${t.happenings?.find((x) => x.id === id)?.name || "..."}”`;
export function tellEffect(line: Line, e: Effect, t: Things): string {
  const [c] = e.if ?? [];
  return `${c ? `${c.is === "event" ? "Na" : "Voor"} ${eventName(t, c.arg)}: ` : ""}${plainEffect(line, e, t)}`;
}
function plainEffect(line: Line, e: Effect, t: Things): string {
  const who = e.role === "*" ? "Iedereen" : e.role === "me" ? "Wie dit deed" : role(line, e.role);
  switch (e.do) {
    case "start": return `${who} krijgt opdracht ${taskName(line, e.arg)}`;
    case "close": return `Opdracht ${taskName(line, e.arg)} vervalt voor ${e.role === "*" ? "iedereen" : e.role === "me" ? "wie dit deed" : who}`;
    case "give": return `${who} krijgt ${item(t, e.arg)}${t.items.find((i) => i.id === e.arg)?.hidden ? ", zonder het te weten" : ""}`;
    case "take": return `${who} raakt ${item(t, e.arg)} kwijt`;
    case "note": return `${who} leest: “${e.arg}”`;
    case "chip": return `${who} krijgt een fiche`;
    case "hint": return `${who} krijgt een hint`;
    case "event": return `Dan gebeurt ${eventName(t, e.arg)}`;
    case "line": return `${who} begint aan de lijn “${t.lines?.find((l) => l.id === e.arg)?.name || "..."}”`;
    case "team": return `${who} hoort nu bij ${t.teams?.find((x) => x.id === e.arg)?.name || "een team"}`;
  }
}

const closed = (s: string) => (/[.!?]”$|\.$/.test(s) ? s : `${s}.`);
export const tellEffects = (line: Line, effects: Effect[], t: Things) =>
  effects.map((e) => tellEffect(line, e, t)).map(closed).join(" ");

/** Kort vervolg met een nummer om op te klikken: "Naar 3.", "Terug naar 1." */
export function tellStep(line: Line, task: Task, e: Effect, t: Things): { text: string; to?: string; after?: string } {
  const to = line.tasks.findIndex((x) => x.id === e.arg);
  if ((e.do !== "start" && e.do !== "close") || to < 0) return { text: closed(tellEffect(line, e, t)) };
  const [c] = e.if ?? [];
  const when = c ? `${c.is === "event" ? "Na" : "Voor"} ${eventName(t, c.arg)}: ` : "";
  const who = e.role === "*" ? "iedereen" : e.role === "me" ? "wie dit deed" : role(line, e.role);
  if (e.do === "close") return { text: `${when}Opdracht `, to: e.arg, after: ` vervalt voor ${who}.` };
  const from = line.tasks.indexOf(task);
  if (e.role !== roleOf(line, task)) return { text: `${when}${who[0]!.toUpperCase()}${who.slice(1)} krijgt `, to: e.arg, after: "." };
  return { text: `${when}${to > from ? "Naar" : to < from ? "Terug naar" : "Opnieuw"} `, to: e.arg, after: "." };
}

/** Eén knop om op te tikken: er valt niets te kiezen */
export const oneChoice = (t: Task) => t.goal === "answer" && t.ask === "choice" && t.options.length === 1;

/** Hoe een uitkomst heet: "Lukt het", "Mislukt het" of de keuze */
export function keyLabel(line: Line, task: Task, key: string, t: Things): string {
  if (key === "done") return task.goal === "read" || oneChoice(task) ? "Daarna" : effectKeys(task).length > 2 ? "Bij elke keuze" : "Lukt het";
  if (key === "failed") return "Mislukt het";
  const scan = task.goal === "scan" && task.scans.find((s) => s.id === key);
  return scan ? tellScan(line, scan, t, roleOf(line, task)) : `Keuze “${task.options.find((o) => o.id === key)?.text || "..."}”`;
}

export function tellBegin(line: Line, task: Task, t: Things): string {
  const b = task.begin;
  const who = role(line, roleOf(line, task));
  if (!b) return `${who} krijgt`;
  if (b.kind === "scan") return `Scant ${who} ${spot(t, b.spot)}${b.item ? ` met ${item(t, b.item)} op zak` : ""}, dan krijgt ${who}`;
  return b.minutes > 0 ? `Na ${b.minutes} ${b.minutes === 1 ? "minuut" : "minuten"} krijgt ${who}` : `${who} krijgt`;
}

export function tellGoal(line: Line, task: Task, t: Things): string {
  const time = task.minutes && task.goal !== "read" ? ` binnen ${task.minutes} ${task.minutes === 1 ? "minuut" : "minuten"}` : "";
  switch (task.goal) {
    case "read": return "Alleen lezen";
    case "scan": return task.scans.length === 0 ? "Scannen" : `${task.scans.map((s) => tellScan(line, s, t, roleOf(line, task))).join(", of ")}${task.needs.length > 0 ? `, met ${task.needs.map((n) => item(t, n)).join(" en ")}` : ""}${time}`;
    case "answer": return `${oneChoice(task) ? `Tikken op “${task.options[0]!.text || "..."}”` : task.ask === "choice" ? "Een keuze maken" : task.ask === "who" ? "De goede persoon aanwijzen" : "Het goede antwoord intypen"}${time}`;
  }
}

/** Opdrachten in de volgorde waarin ze gebeuren */
export function inOrder(line: Line): Task[] {
  const out: Task[] = [];
  const visit = (t: Task | undefined) => {
    if (!t || out.includes(t)) return;
    out.push(t);
    for (const key of effectKeys(t)) for (const e of t.then[key] ?? []) if (e.do === "start") visit(line.tasks.find((x) => x.id === e.arg));
  };
  for (const t of line.tasks) if (t.begin?.kind === "start") visit(t);
  for (const t of line.tasks) if (t.begin) visit(t);
  for (const t of line.tasks) visit(t);
  return out;
}

/** by: de namen van wat de lijn start */
export function tellLine(line: Line, t: Things, by: string[] = []): string[] {
  const out = [by.length > 0 ? `Deze lijn begint bij: ${by.map(low).join(", ")}.` : "Deze lijn start je zelf."];
  for (const task of inOrder(line)) {
    out.push(`${tellBegin(line, task, t)} ${taskName(line, task.id)}. ${tellGoal(line, task, t)}.`);
    for (const key of effectKeys(task)) {
      const effects = task.then[key] ?? [];
      if (effects.length > 0) out.push(`${keyLabel(line, task, key, t)}? ${tellEffects(line, effects, t)}`);
    }
  }
  return out;
}

/** Komt na "Alleen als" */
export function tellCond(c: Cond, t: Things): string {
  const { arg } = CONDS[c.is];
  const list: Named | undefined = arg === "item" ? t.items : arg === "team" ? t.teams : arg === "event" ? t.happenings : t.lines;
  const it = `“${list?.find((x) => x.id === c.arg)?.name || "..."}”`;
  switch (c.is) {
    case "item": return `jij ${it} hebt`;
    case "noItem": return `jij ${it} niet hebt`;
    case "team": return `jij bij ${it} hoort`;
    case "notTeam": return `jij niet bij ${it} hoort`;
    case "done": return `jij klaar bent met ${it}`;
    case "notDone": return `jij niet klaar bent met ${it}`;
    case "event": return `${it} al gebeurd is`;
    case "noEvent": return `${it} nog niet gebeurd is`;
    case "otherItem": return `de ander ${it} heeft`;
    case "otherNoItem": return `de ander ${it} niet heeft`;
    case "otherInTeam": return `de ander bij ${it} hoort`;
    case "sameTeam": return "jullie in hetzelfde team zitten";
    case "otherTeam": return "jullie in een ander team zitten";
  }
}
