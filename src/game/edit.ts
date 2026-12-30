// Schuiven met opdrachten in een lijn. Alles hier past de lijn zelf aan, zodat hetzelfde ook kan op een versie met nog niet bewaarde tekst.
import { effectKeys, type Effect, type Line, type Task } from "./lines";
import { roleOf } from "./tell";

const at = (line: Line, id: string) => line.tasks.findIndex((t) => t.id === id);
const plainStart = (e: Effect) => e.do === "start" && !e.if;

/** Waar een volgende opdracht vanzelf aan vastzit: na elke afloop, of bij de eerste keuze die nog nergens heen gaat als andere keuzes dat al wel doen */
function nextKey(task: Task): string {
  const choices = effectKeys(task).filter((k) => k !== "done" && k !== "failed");
  const leads = (k: string) => (task.then[k] ?? []).some((e) => e.do === "start");
  return (choices.some(leads) && choices.find((k) => !leads(k))) || "done";
}

/** Zet een opdracht direct onder een andere. Met link hoort hij er ook meteen achter, en gaat de rij daarna verder zoals hij was. */
export function putAfter(line: Line, after: string | null, task: Task, link: boolean) {
  const next = structuredClone(task);
  const i = after === null ? -1 : at(line, after);
  const before = line.tasks[i];
  if (!before) {
    line.tasks.push(next);
    return;
  }
  if (link) {
    const role = roleOf(line, before) || line.roles[0]!.id;
    const key = nextKey(before);
    const list = before.then[key] ?? [];
    const moved = list.filter((e) => plainStart(e) && e.role === role);
    before.then[key] = [...list.filter((e) => !moved.includes(e)), { role, do: "start", arg: next.id }];
    // Een kopie gaat zelf al verder waar het origineel heen ging
    const known = next.then.done ?? [];
    const more = moved.filter((e) => !known.some((k) => k.do === "start" && k.arg === e.arg));
    if (more.length > 0) next.then.done = [...known, ...more];
    next.begin = null;
  }
  line.tasks.splice(i + 1, 0, next);
}

/** Dezelfde opdracht nog een keer, met een eigen code */
export function copyOf(task: Task, id: string): Task {
  const copy: Task = { ...structuredClone(task), id, name: task.name ? `${task.name} kopie`.slice(0, 60) : "" };
  for (const e of Object.values(copy.then).flat()) if ((e.do === "start" || e.do === "close") && e.arg === task.id) e.arg = id;
  return copy;
}

/** Haalt een opdracht weg. Wat ervoor stond, gaat door naar wat erna kwam. */
export function removeTask(line: Line, id: string) {
  const i = at(line, id);
  if (i < 0) return;
  const next = (line.tasks[i]!.then.done ?? []).filter((e) => plainStart(e) && e.arg !== id);
  line.tasks.splice(i, 1);
  line.tasks.forEach((t, j) => {
    for (const [key, list] of Object.entries(t.then)) {
      t.then[key] = list.flatMap((e) => {
        if ((e.do !== "start" && e.do !== "close") || e.arg !== id) return [e];
        // Van verderop terug hierheen kan niet meer
        if (e.do === "close" || j >= i) return [];
        return next.filter((n) => n.arg !== t.id && !list.some((x) => x.do === "start" && x.arg === n.arg)).map((n) => ({ ...n, ...(e.if ? { if: e.if } : {}) }));
      });
    }
  });
}

/** Wisselt een opdracht met die erboven. Volgden ze op elkaar, dan draait die volgorde in het spel ook om. */
export function moveUp(line: Line, id: string) {
  const i = at(line, id);
  if (i < 1) return;
  const [first, second] = [line.tasks[i - 1]!, line.tasks[i]!];
  const starts = (first.then.done ?? []).filter((e) => e.do === "start");
  const link = starts[0];
  if (starts.length === 1 && link!.arg === id && !link!.if && link!.role !== "me" && link!.role !== "*" && !second.begin) {
    const role = roleOf(line, first) || line.roles[0]!.id;
    const onward = (second.then.done ?? []).filter((e) => plainStart(e) && e.arg !== first.id && e.arg !== id);
    for (const t of line.tasks.slice(0, i - 1)) for (const e of Object.values(t.then).flat())
      if (e.do === "start" && e.arg === first.id) Object.assign(e, { arg: id, role: link!.role });
    if (first.begin) second.begin = { ...first.begin, role: link!.role };
    first.begin = null;
    first.then.done = [...first.then.done!.filter((e) => e !== link), ...onward];
    second.then.done = [...(second.then.done ?? []).filter((e) => !onward.includes(e)), { role, do: "start", arg: first.id }];
  }
  line.tasks.splice(i - 1, 2, second, first);
}

/** Is er iets veranderd? Een lege lijst is hetzelfde als geen lijst. */
export function same(a: unknown, b: unknown): boolean {
  const bare = (_: string, v: unknown) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).filter(([, x]) => !(Array.isArray(x) && x.length === 0)).sort(([x], [y]) => (x < y ? -1 : 1))) : v;
  return JSON.stringify(a, bare) === JSON.stringify(b, bare);
}
