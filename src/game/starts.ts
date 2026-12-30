// Wat een lijn laat beginnen. De lijn weet dat zelf niet: een locatie, een kaart, de ID-kaart of een opdracht verwijst ernaar.
import { CONDS, type Cond, type CondKind, type Offer } from "./content";
import type { Game, Player, WorldState } from "./engine";
import { spotCard, type EffectKind, type Line, type Spot } from "./lines";

/** Starts die niet bij één kaartje horen */
export type FixedId = "join" | "round" | "pass";
export const FIXED: Record<FixedId, { name: string; text: string }> = {
  join: { name: "Binnenkomst", text: "Een nieuwe speler krijgt één van deze lijnen." },
  round: { name: "Vaste tijden", text: "Wie nog weinig te doen heeft, krijgt één van deze lijnen." },
  pass: { name: "ID-kaart", text: "Scan je de ID-kaart van een ander, dan kan een lijn beginnen." },
};
export const FIXED_IDS = Object.keys(FIXED) as FixedId[];

/** Een team is een eigen gegeven van een speler, geen voorwerp */
export interface Team { id: string; name: string; /** Alleen voor wie erbij hoort */ text?: string }
/** Een naam aan het eind van een zin; een afkorting als S.P.I.O.N. heeft zijn punt al */
export const endDot = (s: string) => (s.endsWith(".") ? s : `${s}.`);
/** Het hele verhaal. Verwijst naar lijnen; een lijn kan in meer stories zitten. */
export interface Story { id: string; name: string; lines: string[] }

/** Een schakelaar voor het hele feest: nog niet gebeurd, of wel. Er gebeurt meteen alleen wat in then staat. */
export interface GameEvent {
  id: string;
  name: string;
  /** "22:00" om hem vanzelf te laten gebeuren; leeg is niet. zone: de tijdzone van wie dat invulde. */
  time: string;
  zone: string;
  /** Sinds wanneer die tijd geldt */
  since: number;
  /** who: "*" is iedereen, "me" is wie hem aanzette, "team:<id>" is een team */
  then: { who: string; do: EventDo; arg: string }[];
}
export const EVENT_DO = ["note", "line", "give", "take", "team", "chip", "hint"] as const satisfies EffectKind[];
export type EventDo = (typeof EVENT_DO)[number];

export const fixedOf = (w: Pick<WorldState, "fixed">) => (w.fixed ??= { join: [], round: [], pass: [] });
export const lineStart = (line: string): Offer => ({ id: `start-${line}`, get: "line", arg: line, label: "", cost: 0, wait: null, auto: true });

/** De lijst waar een start in staat: vast, op een kaartje, of klaar voor een plek die nog geen kaartje heeft */
export function startsAt(w: WorldState, from: string): Offer[] | null {
  if (from in FIXED) return fixedOf(w)[from as FixedId];
  const spot = w.spots?.find((s) => s.id === from);
  const card = w.cards.find((c) => c.code === from) ?? spotCard(w, spot);
  if (card) return ["place", "prop", "secret"].includes(card.kind) ? (card.offers ??= []) : null;
  return spot ? (spot.starts ??= []) : null;
}
export function addStart(w: WorldState, from: string, offer: Offer) {
  const list = startsAt(w, from);
  if (list && !list.some((o) => o.get === "line" && o.arg === offer.arg)) list.push(structuredClone(offer));
}
/** Een plek kreeg net een kaartje: wat klaarstond, hoort nu daarbij */
export function handOver(w: WorldState, spot: Spot) {
  if (!spot.starts || !spotCard(w, spot)) return;
  const { starts } = spot;
  delete spot.starts;
  for (const o of starts) addStart(w, spot.id, o);
}

type Sources = Pick<WorldState, "cards" | "spots" | "lines" | "fixed" | "happenings">;
/** Overal waar een start kan staan */
export const sourcesOf = (w: Sources): { from: string; name: string; offers: Offer[] }[] => [
  ...FIXED_IDS.map((id) => ({ from: id, name: FIXED[id].name, offers: w.fixed?.[id] ?? [] })),
  ...w.cards.map((c) => ({ from: c.code, name: c.name ?? `Geheime kaart ${c.number}`, offers: c.offers ?? [] })),
  ...(w.spots ?? []).map((s) => ({ from: s.id, name: s.name, offers: s.starts ?? [] })),
];
export interface Starter { from: string; name: string; kind: "place" | "line" | "event" }
/** Wie of wat deze lijn start. kind "line": een opdracht uit die lijn. Alleen een "place" is bij de lijn zelf te kiezen. */
export function startersOf(w: Sources, id: string): Starter[] {
  return [
    ...sourcesOf(w).filter((s) => s.offers.some((o) => o.get === "line" && o.arg === id)).map(({ from, name }) => ({ from, name, kind: "place" as const })),
    ...(w.lines ?? []).filter((l) => leadsTo(l).includes(id)).map((l) => ({ from: l.id, name: l.name, kind: "line" as const })),
    ...(w.happenings ?? []).filter((e) => e.then.some((x) => x.do === "line" && x.arg === id)).map((e) => ({ from: e.id, name: e.name, kind: "event" as const })),
  ];
}
/** Naar welke lijnen de opdrachten van deze lijn leiden */
export const leadsTo = (line: Pick<Line, "tasks">) =>
  line.tasks.flatMap((t) => Object.values(t.then).flat()).filter((e) => e.do === "line" && e.arg).map((e) => e.arg);

/** Staat dit id ergens in een lijn, op een kaartje of bij een start? */
export function whereUsed(w: WorldState, id: string): string | null {
  const has = (x: unknown) => JSON.stringify(x).includes(`"${id}"`);
  return (w.lines ?? []).find(has)?.name ?? sourcesOf(w).find((s) => has(s.offers))?.name
    ?? (w.happenings ?? []).find((e) => has(e.then) || JSON.stringify(e.then).includes(`"team:${id}"`))?.name ?? null;
}

// ---------- voorwaarden ----------

/** other: wie er gescand is. Komt er een soort bij, dan hier en in CONDS. */
export function holds(c: Cond, game: Game, me: Player, other: Player | null): boolean {
  switch (c.is) {
    case "item": return me.items.includes(c.arg);
    case "noItem": return !me.items.includes(c.arg);
    case "team": return me.team === c.arg;
    case "notTeam": return me.team !== c.arg;
    case "done": return !!me.finished?.includes(c.arg);
    case "notDone": return !me.finished?.includes(c.arg);
    case "event": return !!game.happened?.[c.arg];
    case "noEvent": return !game.happened?.[c.arg];
    case "otherItem": return !!other?.items.includes(c.arg);
    case "otherNoItem": return !!other && !other.items.includes(c.arg);
    case "otherInTeam": return !!other && other.team === c.arg;
    case "sameTeam": return !!me.team && other?.team === me.team;
    case "otherTeam": return !!me.team && !!other?.team && other.team !== me.team;
  }
}
export const allHold = (o: Offer, game: Game, me: Player, other: Player | null = null) => (o.if ?? []).every((c) => holds(c, game, me, other));

export function condProblem(w: Pick<WorldState, "items" | "lines" | "teams" | "happenings">, c: Cond): string | null {
  const { arg } = CONDS[c.is];
  if (arg === "item" && !w.items?.some((x) => x.id === c.arg)) return "Kies de spullen bij de voorwaarde.";
  if (arg === "team" && !w.teams?.some((x) => x.id === c.arg)) return "Kies het team bij de voorwaarde.";
  if (arg === "line" && !w.lines?.some((x) => x.id === c.arg)) return "Kies de lijn bij de voorwaarde.";
  if (arg === "event" && !w.happenings?.some((x) => x.id === c.arg)) return "Kies de gebeurtenis bij de voorwaarde.";
  return null;
}

// ---------- gebeurtenissen ----------

export function eventProblems(w: Pick<WorldState, "items" | "lines" | "teams">, e: GameEvent): string[] {
  const has = (list: { id: string }[] | undefined, id: string) => !!list?.some((x) => x.id === id);
  return e.then.flatMap((x) => [
    ...(x.who === "*" || x.who === "me" || has(w.teams, x.who.slice(5)) ? [] : ["Kies voor wie het is."]),
    ...(x.do === "note" && !x.arg ? ["Schrijf het bericht."] : []),
    ...((x.do === "give" || x.do === "take") && !has(w.items, x.arg) ? ["Kies de spullen."] : []),
    ...(x.do === "line" && !has(w.lines, x.arg) ? ["Kies een lijn."] : []),
    ...(x.do === "team" && !has(w.teams, x.arg) ? ["Kies een team."] : []),
  ]);
}
/** Wat een gebeurtenis aanzet, en wat er daarna anders loopt */
export function linksOf(w: Sources, id: string): { by: { id: string; name: string }[]; lines: { id: string; name: string }[]; places: { id: string; name: string }[] } {
  const about = (list: Cond[] | undefined) => !!list?.some((c) => (["event", "noEvent"] as CondKind[]).includes(c.is) && c.arg === id);
  const effects = (l: Line) => l.tasks.flatMap((t) => Object.values(t.then).flat());
  const short = ({ id, name }: Line) => ({ id, name });
  return {
    by: (w.lines ?? []).filter((l) => effects(l).some((e) => e.do === "event" && e.arg === id)).map(short),
    lines: (w.lines ?? []).filter((l) => effects(l).some((e) => about(e.if))).map(short),
    places: sourcesOf(w).filter((s) => s.offers.some((o) => about(o.if))).map((s) => ({ id: s.from, name: s.name })),
  };
}
/** De eerste keer na dit moment dat het daar zo laat is */
export function nextClock(after: number, time: string, zone: string): number {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const format = (timeZone?: string) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(after);
  let now: string;
  try { now = format(zone || "UTC"); } catch { now = format("UTC"); }
  const [nh, nm] = now.split(":").map(Number) as [number, number];
  const wait = ((h * 60 + m - nh * 60 - nm + 1440 - 1) % 1440) + 1;
  return Math.floor(after / 60_000) * 60_000 + wait * 60_000;
}
/** Wanneer deze gebeurtenis vanzelf komt; null als dat niet meer of nooit gebeurt */
export function eventAt(game: Game, e: GameEvent): number | null {
  if (!e.time || game.happened?.[e.id]) return null;
  return nextClock(Math.max(game.startedAt ?? 0, e.since, game.undone?.[e.id] ?? 0), e.time, e.zone);
}

// ---------- stories ----------

/** De lijnen van een story in lagen: wat uit een andere lijn volgt, staat eronder */
export function layersOf(w: Sources, ids: string[]): string[][] {
  const before = (id: string) => ids.filter((x) => x !== id && (leadsTo(w.lines?.find((l) => l.id === x) ?? { tasks: [] }).includes(id)
    || sourcesOf(w).some((s) => s.offers.some((o) => o.get === "line" && o.arg === id && o.if?.some((c) => c.is === "done" && c.arg === x)))));
  const depth = new Map<string, number>();
  const visit = (id: string, path: string[]): number => {
    if (path.includes(id)) return -1;
    if (!depth.has(id)) depth.set(id, Math.max(-1, ...before(id).map((x) => visit(x, [...path, id]))) + 1);
    return depth.get(id)!;
  };
  const layers: string[][] = [];
  for (const id of ids) (layers[visit(id, [])] ??= []).push(id);
  return layers.filter((l) => l?.length > 0);
}
