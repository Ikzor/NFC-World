// Opdrachtenlijnen: opdrachten die op elkaar aansluiten, met rollen voor verschillende spelers.
// Een Line is wat de beheerder schrijft. Een Run is die lijn tijdens de avond, met echte spelers.
import {
  addLog, byId, cleanOffers, GameError, giveFact, needGame, owns, pushPing, randomCode, releasePings, shuffle, textOf,
  type Card, type Ctx, type Game, type Player, type WorldState,
} from "./engine";
import { FACT_KEYS, FACTS, MINUTE, OFFERS, type Cond, type Offer } from "./content";
import { EXAMPLES, LINES } from "./starters";
import {
  addStart, allHold, endDot, EVENT_DO, eventAt, eventProblems, fixedOf, handOver, holds, leadsTo, lineStart, sourcesOf, startersOf, startsAt, whereUsed, type EventDo, type GameEvent, type Story, type Team,
} from "./starts";
import type { AskView, QuestStatus, QuestView } from "./views";

// ---------- wat de beheerder schrijft ----------

/** Een plek met een vaste code. Welk kaartje erbij hoort, kan altijd veranderen. */
export interface Spot { id: string; name: string; card: string | null; /** Eerdere namen, want die kunnen nog in teksten staan */ was?: string[]; /** Het kaartje is weggehaald */ gone?: boolean; /** Starts die wachten tot deze plek een kaartje heeft */ starts?: Offer[] }
/** hidden: de drager weet niet dat hij het heeft. icon: een emoji. use: wat je ermee kunt. steal: een ander mag het stelen; dat kan in het spel nog nergens. */
export interface Item { id: string; name: string; text: string; hidden: boolean; icon?: string; use?: string; steal?: boolean }

/** random: het spel kiest iemand. scan: wie er gescand wordt. finder: wie een kaartje vindt en nog geen rol heeft. */
export type RolePick = "random" | "scan" | "finder";
export interface Role { id: string; name: string; pick: RolePick }

/** start: zoveel minuten na het begin. scan: als deze rol die plek scant, eventueel alleen met een voorwerp op zak. */
export interface Begin { role: string; kind: "start" | "scan"; minutes: number; spot: string; item: string }
/** by: de rol die scant, leeg is de speler zelf. what: spot:<plek>, id:<rol> of any:<rol> (een willekeurige ander, die deze rol krijgt) */
export interface Scan { id: string; by: string; what: string }
export type EffectKind = "start" | "close" | "give" | "take" | "note" | "chip" | "hint" | "line" | "team" | "event";
/** role "*" is iedereen, "me" is wie de opdracht deed. arg: een opdracht, een voorwerp, een tekst, een andere lijn of een team. */
export interface Effect { role: string; do: EffectKind; arg: string; /** Alleen voor of na een gebeurtenis */ if?: Cond[] }

export interface Task {
  id: string;
  name: string;
  text: string;
  /** Hoe de opdracht begint; null als een andere opdracht hem uitdeelt */
  begin: Begin | null;
  /** Dit krijgt de speler erbij */
  gives: string;
  goal: "read" | "scan" | "answer";
  /** Meer dan één betekent: de scan is een keuze */
  scans: Scan[];
  /** Zonder deze spullen telt de scan niet */
  needs: string[];
  /** choice: knoppen. typed: een woord of code. who: een speler aanwijzen. */
  ask: "choice" | "typed" | "who";
  question: string;
  options: { id: string; text: string }[];
  /** typed: het goede antwoord. who: de goede rol. */
  right: string;
  minutes: number | null;
  tries: number | null;
  /** Grote klok bovenin beeld */
  clock: boolean;
  /** "done" bij gelukt, "failed" bij mislukt, of het id van een keuze */
  then: Record<string, Effect[]>;
}

/** Opdrachten die bij elkaar horen. Wat hem start, staat in starts.ts. */
export interface Line {
  id: string;
  /** Verandert bij elke wijziging */
  rev: number;
  name: string;
  on: boolean;
  repeat: boolean;
  /** Bij de eerste rol begint de lijn */
  roles: Role[];
  tasks: Task[];
}

// ---------- wat het spel bijhoudt ----------

export type QuestState = "wait" | "open" | "done" | "failed" | "dropped" | "closed";
export interface Quest {
  id: string;
  task: string;
  role: string;
  playerId: string;
  state: QuestState;
  /** Begonnen, of wanneer hij gaat beginnen */
  at: number;
  until: number | null;
  tries: number;
  /** De tekst zoals de speler hem kreeg, met namen ingevuld */
  text: string;
  question: string;
  from: string;
  /** Alleen lezen: staat nog in beeld */
  unread?: boolean;
  endedAt?: number;
  /** Hoe vaak de lijn hiervoor is teruggegaan naar een eerdere opdracht */
  round?: number;
  /** Wat er is uitgedeeld sinds een speler voor het laatst iets deed */
  chain?: { key: string; at: number }[];
}
export interface Run {
  id: string;
  /** Sleutel in Game.scripts */
  script: string;
  line: string;
  startedAt: number;
  test: boolean;
  /** rol -> speler */
  people: Record<string, string>;
  quests: Quest[];
  /** Klaar, en bijgeschreven bij wie hem begon */
  over?: boolean;
}

export const MAX_OPEN = 4;
const MAX_LINES = 80;
export const MAX_TASKS = 60;
const MAX_SIZE = 700_000;
const KEEP_RUNS = 300;
/** Zo lang na het laatste teken van leven geldt iemand als weg */
const AWAY_AFTER = 2 * 60 * MINUTE;
const NEW_FOR = 5 * MINUTE;
const LATE_AT = 2 * MINUTE;

const linesOf = (w: WorldState) => (w.lines ??= []);
export const itemOf = (w: WorldState, id: string | undefined) => w.items?.find((i) => i.id === id);
const scriptOf = (game: Game, run: Run): Line => game.scripts[run.script]!;
const taskOf = (line: Line, id: string) => line.tasks.find((t) => t.id === id);
const isAlive = (q: Quest) => q.state === "open" || q.state === "wait";
const isRunning = (run: Run) => run.quests.some(isAlive);
const isHere = (p: Player, ctx: Ctx) => p.present && (!!p.test || ctx.now - p.seenAt < AWAY_AFTER);
const openCount = (game: Game, id: string) => game.runs.flatMap((r) => r.quests).filter((q) => q.playerId === id && isAlive(q)).length;

// ---------- plekken en teksten ----------

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const bare = (s: string) => plain(s).replace(/^(de|het|een) /, "");
/** "De bar" wordt midden in een zin "de bar" */
const inSentence = (label: string) => label.replace(/^(De|Het|Een) /, (word) => word.toLowerCase());

export function spotCard(w: Pick<WorldState, "cards">, spot: Spot | undefined): Card | null {
  if (!spot) return null;
  return w.cards.find((c) => c.code === spot.card) ?? null;
}
const spotName = (w: WorldState, spot: Spot) => spotCard(w, spot)?.name ?? spot.name;
/** Elke naam waaronder een tekst een plek kan noemen; de huidige eerst */
const spotWords = (w: WorldState) => (w.spots ?? []).flatMap((s) => [spotName(w, s), s.name, ...(s.was ?? [])].map((name) => ({ id: s.id, name })));
const spotsAt = (w: WorldState, code: string) => (w.spots ?? []).filter((s) => spotCard(w, s)?.code === code).map((s) => s.id);

/** Een nieuwe locatie of een nieuw voorwerp is meteen te gebruiken in een lijn */
export function newSpot(w: WorldState, card: Card, wanted?: string) {
  const spots = (w.spots ??= []);
  if (spots.some((s) => s.card === card.code)) return;
  // Een lijn kan al op een plek met deze naam wachten
  const waiting = spots.find((s) => !spotCard(w, s) && (s.id === wanted || [s.name, ...(s.was ?? [])].some((n) => bare(n) === bare(card.name!))));
  if (waiting) {
    waiting.card = card.code;
    delete waiting.gone;
    handOver(w, waiting);
    return;
  }
  const base = wanted ?? (bare(card.name!).replace(/ /g, "-").toUpperCase() || "PLEK");
  let id = base;
  for (let n = 2; spots.some((s) => s.id === id); n++) id = `${base}-${n}`;
  spots.push({ id, name: card.name!, card: card.code });
}

/** Voor een naam verandert: lijnen blijven dit kaartje bedoelen, en teksten met de oude naam blijven kloppen */
export function keepSpot(w: WorldState, card: Card, name: string) {
  for (const s of w.spots ?? []) if (spotCard(w, s)?.code === card.code) {
    if (card.name !== name) s.was = [...new Set([card.name!, ...(s.was ?? [])])].slice(0, 10);
  }
}
/** Het kaartje is weg. Een plek die geen lijn noemt, gaat mee. */
export function forgetSpot(w: WorldState, card: Card) {
  for (const s of w.spots ?? []) if (s.card === card.code) {
    if (card.name && card.name !== s.name) Object.assign(s, { name: card.name, was: [s.name, ...(s.was ?? [])] });
    Object.assign(s, { card: null, gone: true });
    // Komt deze plek terug, dan begint er weer wat er begon
    const starts = (card.offers ?? []).filter((o) => o.get === "line" && o.auto);
    if (starts.length > 0) s.starts = starts;
  }
  const running = Object.values(w.game?.scripts ?? {});
  w.spots = (w.spots ?? []).filter((s) => !s.gone || usesOf(w, s.id).length > 0 || usesOf(w, s.id, running).length > 0);
}
/** Opdrachten die op deze plek wachten, vervallen */
export function closeAt(w: WorldState, code: string, ctx: Ctx) {
  const spots = spotsAt(w, code);
  for (const r of w.game?.runs ?? []) for (const q of r.quests)
    if (isAlive(q) && targets(taskOf(scriptOf(w.game!, r), q.task)!, "spot:").some((s) => spots.includes(s))) Object.assign(q, { state: "closed", endedAt: ctx.now });
}

/** Hoeveel opdrachten per lijn deze plek gebruiken: om te scannen, om te beginnen of in de tekst. Een lijn die er begint, telt ook. */
export function usesOf(w: WorldState, id: string, lines = linesOf(w)): { line: string; name: string; count: number }[] {
  const spots = spotWords(w);
  const spot = w.spots?.find((s) => s.id === id);
  const startsHere = spotCard(w, spot)?.offers ?? spot?.starts;
  return lines.flatMap((line) => {
    const named = (text: string) => wordsIn(text).some((word) => {
      const known = readWord(word, { roles: line.roles, spots, items: w.items ?? [] });
      return known?.is === "spot" && known.spot === id;
    });
    const count = Number(!!startsHere?.some((o) => o.get === "line" && o.arg === line.id)) + line.tasks.filter((t) => targets(t, "spot:").includes(id)
      || (t.begin?.kind === "scan" && t.begin.spot === id) || [t.text, t.question, ...Object.values(t.then).flat().filter((e) => e.do === "note").map((e) => e.arg)].some(named)).length;
    return count > 0 ? [{ line: line.id, name: line.name, count }] : [];
  });
}

/** Tot 0.20 had elke locatie een vaste soort, en wees een plek zonder kaartje naar de eerste van die soort */
export function freePlaces(w: WorldState) {
  type Old<T> = T & { action?: string };
  const places = w.cards.filter((c) => c.kind === "place") as Old<Card>[];
  if (![...places, ...(w.spots ?? []) as Old<Spot>[]].some((x) => x.action !== undefined)) return;
  for (const s of (w.spots ?? []) as Old<Spot>[]) {
    if (s.action === undefined) continue;
    const same = places.filter((c) => c.action === s.action);
    if (!spotCard(w, s)) s.card = (same.find((c) => c.enabled) ?? same[0])?.code ?? null;
    if (!s.card) s.gone = true;
    delete s.action;
  }
  for (const c of places) {
    const kind = EXAMPLES.find((x) => x.was === c.action);
    const extra = kind?.offers.filter((o) => !OFFERS[o.get].button) ?? [];
    c.offers ??= kind?.offers.filter((o) => OFFERS[o.get].button) ?? [];
    c.offers = structuredClone([...c.offers.filter((o) => c.action !== "guestbook" && !extra.some((x) => x.id === o.id)), ...extra]);
    c.story ??= kind?.text ?? "";
    delete c.action;
  }
  for (const c of places) newSpot(w, c);
  w.spots = (w.spots ?? []).filter((s) => !s.gone || usesOf(w, s.id).length > 0);
}

type Words = { roles: Role[]; spots: { id: string; name: string }[]; items: Item[] };
type Word =
  | { is: "subject" }
  | { is: "name" | "code" | "fact" | "team"; role: string }
  | { is: "pair"; roles: string[] }
  | { is: "holder"; item: string }
  | { is: "spot"; spot: string };
/** Wat {iets} in een tekst betekent; null als het spel het niet kent */
export function readWord(raw: string, { roles, spots, items }: Words): Word | null {
  const word = raw.trim();
  const role = (name: string) => roles.find((r) => plain(r.name) === plain(name))?.id;
  if (plain(word) === "naam") return { is: "subject" };
  const direct = role(word);
  if (direct) return { is: "name", role: direct };
  const special = word.match(/^(codenaam|feit|houder|team) (.+)$/i);
  if (special) {
    const [, kind, rest] = special as unknown as [string, string, string];
    if (kind.toLowerCase() === "houder") {
      const item = items.find((i) => bare(i.name) === bare(rest));
      if (item) return { is: "holder", item: item.id };
    }
    const id = role(rest);
    if (id && kind.toLowerCase() !== "houder") return { is: ({ feit: "fact", team: "team" } as const)[kind.toLowerCase() as "feit"] ?? "code", role: id };
  }
  const pair = word.split(/ en /).map(role);
  if (pair.length === 2 && pair[0] && pair[1]) return { is: "pair", roles: pair as string[] };
  const spot = spots.find((s) => plain(s.id) === plain(word) || bare(s.name) === bare(word));
  return spot ? { is: "spot", spot: spot.id } : null;
}
const WORD = /(^|[.!?:]\s+)?\{([^{}]+)\}/g;
export const wordsIn = (text: string) => [...text.matchAll(WORD)].map((m) => m[2]!);

/** Over wie de opdracht gaat: voor {naam} */
const subjectOf = (task: Task) =>
  task.scans.map((s) => (s.what.startsWith("id:") ? s.what.slice(3) : s.by)).find((r) => r !== "") ?? "";

function fill(w: WorldState, game: Game, run: Run, text: string, task: Task, ctx: Ctx): string {
  const line = scriptOf(game, run);
  const nobody = "een onbekende agent";
  const who = (role: string) => personFor(w, game, run, role, ctx);
  const nameOf = (role: string) => who(role)?.name ?? nobody;
  const spots = (w.spots ?? []).map((s) => ({ id: s.id, name: spotName(w, s) }));
  return text.replace(WORD, (all, start: string | undefined, raw: string) => {
    const word = readWord(raw, { roles: line.roles, spots: spotWords(w), items: w.items ?? [] });
    const say = () => {
      switch (word?.is) {
        case "subject": return subjectOf(task) ? nameOf(subjectOf(task)) : `{${raw}}`;
        case "name": return nameOf(word.role);
        case "code": return who(word.role)?.codename ?? nobody;
        case "team": return w.teams?.find((t) => t.id === who(word.role)?.team)?.name ?? "geen team";
        case "fact": {
          const p = who(word.role);
          const fact = FACT_KEYS[Math.floor(ctx.rand() * FACT_KEYS.length)]!;
          return p ? `${FACTS[fact].label.toLowerCase()}: ${p.cover[fact]}` : "niets bekend";
        }
        // Op alfabet, zodat de volgorde niets verraadt
        case "pair": return word.roles.map(nameOf).sort((a, b) => a.localeCompare(b)).join(" en ");
        case "holder": return game.players.filter((p) => p.items.includes(word.item)).map((p) => p.name).join(" en ") || "niemand";
        case "spot": {
          const name = spots.find((s) => s.id === word.spot)!.name;
          return start === undefined ? inSentence(name) : name;
        }
        default: return `{${raw}}`;
      }
    };
    // Staat er al een lidwoord voor ("de {roulettetafel}"), dan niet nog een
    return `${start ?? ""}${say()}`;
  }).replace(/\b(de|het|een) (de|het|een) /gi, "$1 ");
}

// ---------- controleren ----------

const targets = (task: Task, prefix: string) => task.goal !== "scan" ? []
  : task.scans.filter((s) => s.what.startsWith(prefix)).map((s) => s.what.slice(prefix.length));
/** Rollen van wie de pas gescand wordt */
const scannedRoles = (line: Line) => new Set(line.tasks.flatMap((t) => targets(t, "id:")));
export const minPlayers = (line: Line) => Math.max(1, line.roles.filter((r, i) => i === 0 || r.pick !== "finder").length);
export const usedSpots = (line: Line) => new Set([
  ...line.tasks.flatMap((t) => [...targets(t, "spot:"), ...(t.begin?.kind === "scan" ? [t.begin.spot] : [])]),
]);

export interface Problem { task: string | null; text: string; /** Hoe vaak dit mist; leeg is één keer */ times?: number }
/** Wat er nog mist voordat een lijn kan beginnen, in gewone taal */
export function problemsOf(w: WorldState, line: Line): Problem[] {
  const out: Problem[] = [];
  const add = (text: string, task: string | null = null) => {
    const same = out.find((p) => p.text === text && p.task === task);
    if (same) same.times = (same.times ?? 1) + 1;
    else out.push({ task, text });
  };
  const hasRole = (id: string) => line.roles.some((r) => r.id === id);
  const item = (id: string) => !!itemOf(w, id);
  const checkSpot = (id: string, task: string | null) => {
    const spot = w.spots?.find((s) => s.id === id);
    if (!spot) return add("Kies een plek.", task);
    const card = spotCard(w, spot);
    if (!card) add(spot.gone ? `“${spot.name}” is weg. Kies een andere plek.` : `Bij “${spot.name}” hoort nog geen kaartje.`, task);
    else if (card.kind === "place" && !card.enabled) add(`${card.name} doet nu niet mee.`, task);
  };
  if (!line.name) add("Geef de lijn een naam.");
  if (line.tasks.length === 0) add("Voeg een opdracht toe.");
  const first = line.roles[0];
  if (line.tasks.length > 0 && !line.tasks.some((t) => t.begin?.kind === "start" && t.begin.role === first?.id))
    add(`${first?.name ?? "De eerste rol"} heeft nog geen opdracht om mee te beginnen.`);
  const started = new Set(line.tasks.flatMap((t) => Object.values(t.then).flat()).filter((e) => e.do === "start").map((e) => e.arg));

  for (const t of line.tasks) {
    const say = (text: string) => add(text, t.id);
    if (!t.name) say("Geef de opdracht een naam.");
    if (!t.text) say("Schrijf wat de speler leest.");
    if (!t.begin && !started.has(t.id)) say("Niemand krijgt deze opdracht nog.");
    if (t.begin && !hasRole(t.begin.role)) say("Kies wie de opdracht krijgt.");
    if (t.begin?.kind === "scan") checkSpot(t.begin.spot, t.id);
    if (t.gives && !item(t.gives)) say("Kies de spullen opnieuw.");
    if (t.goal === "scan") {
      if (t.scans.length === 0) say("Kies wat er gescand wordt.");
      for (const s of t.scans) {
        const [kind, id] = [s.what.split(":")[0], s.what.slice(s.what.indexOf(":") + 1)];
        if (!s.what) say("Kies wat er gescand wordt.");
        else if (kind === "spot") checkSpot(id, t.id);
        else if (!hasRole(id)) say("Kies wiens ID-kaart er gescand wordt.");
        if (s.by && !hasRole(s.by)) say("Kies wie er scant.");
      }
      if (t.needs.some((n) => !item(n))) say("Kies de spullen opnieuw.");
    }
    if (t.goal === "answer") {
      // Eén knop spreekt voor zich
      if (!t.question && !(t.ask === "choice" && t.options.length === 1)) say("Schrijf de vraag.");
      if (t.ask === "choice" && (t.options.length === 0 || t.options.some((o) => !o.text))) say("Vul elke keuze in, of haal hem weg.");
      if (t.ask === "typed" && !plain(t.right)) say("Vul het goede antwoord in.");
      if (t.ask === "who" && !hasRole(t.right)) say("Kies wie het goede antwoord is.");
    }
    const live = effectKeys(t);
    for (const [key, effects] of Object.entries(t.then)) for (const e of live.includes(key) ? effects : []) {
      if (e.role !== "*" && e.role !== "me" && !hasRole(e.role)) say("Kies bij het vervolg voor wie het is.");
      if ((e.do === "start" || e.do === "close") && !taskOf(line, e.arg)) say("Kies bij het vervolg een opdracht.");
      if ((e.do === "give" || e.do === "take") && !item(e.arg)) say("Kies bij het vervolg de spullen.");
      if (e.do === "line" && !w.lines?.some((l) => l.id === e.arg)) say("Kies bij het vervolg een lijn.");
      if (e.do === "team" && !w.teams?.some((x) => x.id === e.arg)) say("Kies bij het vervolg een team.");
      if ([...(e.do === "event" ? [e.arg] : []), ...(e.if ?? []).map((c) => c.arg)].some((x) => !w.happenings?.some((y) => y.id === x))) say("Kies bij het vervolg een gebeurtenis.");
      if (e.do === "note" && !e.arg) say("Schrijf het briefje bij het vervolg.");
    }
    const words = { roles: line.roles, spots: spotWords(w), items: w.items ?? [] };
    for (const text of [t.text, t.question, ...Object.values(t.then).flat().filter((e) => e.do === "note").map((e) => e.arg)])
      for (const word of wordsIn(text)) {
        const known = readWord(word, words);
        if (!known || (known.is === "subject" && !subjectOf(t))) say(`Het spel weet niet wat {${word}} is.`);
      }
  }
  return out;
}

const isChoice = (t: Task) => (t.goal === "scan" && t.scans.length > 1) || (t.goal === "answer" && t.ask === "choice");
/** Bij welke uitkomsten er een vervolg kan zijn */
export const effectKeys = (t: Task): string[] => t.goal === "read" ? ["done"]
  : [...(isChoice(t) ? (t.goal === "scan" ? t.scans : t.options).map((x) => x.id) : []), "done", "failed"];

// ---------- bewaren ----------

/** Een emoji kan uit meer tekens bestaan; dit pakt de eerste heel */
const firstSign = (s: string) => [...new Intl.Segmenter("nl").segment(s)][0]?.segment ?? "";
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(v) ? v.slice(0, max) : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object");
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T => options.find((o) => o === v) ?? options[0]!;
const whole = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? v as number : null);

/** Bewaart alleen bekende velden. Half af mag: problemsOf zegt wat er nog mist. */
export function cleanLine(raw: unknown, id: string, rev: number): Line {
  const l = (raw ?? {}) as Record<string, unknown>;
  const conds = (v: unknown): Cond[] => list(v, 1).filter((c) => c.is === "event" || c.is === "noEvent").map((c) => ({ is: c.is as "event", arg: text(c.arg, 40) }));
  const effect = (e: Record<string, unknown>): Effect =>
    ({ role: text(e.role, 40), do: oneOf(e.do, ["note", "start", "close", "give", "take", "chip", "hint", "line", "team", "event"] as const), arg: text(e.arg, 400),
      ...(conds(e.if).length > 0 ? { if: conds(e.if) } : {}) });
  const line: Line = {
    id, rev, name: text(l.name, 60), on: l.on === true, repeat: l.repeat === true,
    roles: list(l.roles, 12).map((r) => ({ id: text(r.id, 40), name: text(r.name, 30), pick: oneOf(r.pick, ["random", "scan", "finder"] as const) })).filter((r) => r.id),
    tasks: list(l.tasks, MAX_TASKS).map((t): Task => {
      const b = t.begin as Record<string, unknown> | null | undefined;
      const then = (t.then && typeof t.then === "object" ? t.then : {}) as Record<string, unknown>;
      const task: Task = {
        id: text(t.id, 40), name: text(t.name, 60), text: text(t.text, 500),
        begin: b && typeof b === "object"
          ? { role: text(b.role, 40), kind: oneOf(b.kind, ["start", "scan"] as const), minutes: whole(b.minutes, 0, 240) ?? 0, spot: text(b.spot, 40), item: text(b.item, 40) } : null,
        gives: text(t.gives, 40), goal: oneOf(t.goal, ["read", "scan", "answer"] as const),
        scans: list(t.scans, 8).map((s) => ({ id: text(s.id, 40), by: text(s.by, 40), what: text(s.what, 60) })),
        needs: (Array.isArray(t.needs) ? t.needs : []).slice(0, 6).map((n) => text(n, 40)),
        ask: oneOf(t.ask, ["choice", "typed", "who"] as const), question: text(t.question, 200),
        options: list(t.options, 8).map((o) => ({ id: text(o.id, 40), text: text(o.text, 60) })),
        right: text(t.right, 60), minutes: whole(t.minutes, 1, 240), tries: whole(t.tries, 1, 20), clock: t.clock === true, then: {},
      };
      for (const key of effectKeys(task)) {
        const effects = list(then[key], 12).map(effect);
        if (effects.length > 0) task.then[key] = effects;
      }
      return task;
    }).filter((t) => t.id),
  };
  if (new Set(line.roles.map((r) => r.id)).size < line.roles.length || new Set(line.tasks.map((t) => t.id)).size < line.tasks.length)
    throw new GameError("Twee onderdelen hebben dezelfde code.");
  if (line.roles.length === 0) line.roles.push({ id: "r1", name: "Speler", pick: "random" });
  return line;
}

const missing = <T extends { id: string }>(have: T[] | undefined, all: T[]) =>
  [...(have ?? []), ...structuredClone(all.filter((x) => !have?.some((y) => y.id === x.id)))];

/** Zet de eerste lijn en de plekken klaar; wat er al is, blijft zoals het is */
export function addStarters(w: WorldState) {
  w.items ??= [];
  w.spots ??= [];
  if (!w.lines) for (const l of LINES) addStart(w, "join", lineStart(l.id));
  w.lines = missing(w.lines, LINES);
  // Eigen locaties van voor deze versie horen ook een plek te hebben
  for (const c of w.cards) if (c.kind === "place" || c.kind === "prop") newSpot(w, c);
}

/** Zo stond een start tot 0.21 in de lijn zelf */
function oldStart(l: Record<string, unknown>): string | null {
  return l.start === "join" || l.start === "round" ? l.start : l.start === "scan" ? text(l.spot, 40) || null : null;
}
export function freeStarts(w: WorldState) {
  for (const line of linesOf(w) as (Line & { start?: string; spot?: string })[]) {
    if (line.start === undefined) continue;
    const from = oldStart(line as unknown as Record<string, unknown>);
    if (from) addStart(w, from, lineStart(line.id));
    delete line.start;
    delete line.spot;
  }
}

// ---------- spelers kiezen ----------

const roleIn = (line: Line, id: string) => line.roles.find((r) => r.id === id);

/** Wie nu weinig te doen heeft en deze lijn nog niet kent, gaat voor */
function byLoad(game: Game, line: Line, people: Player[], ctx: Ctx): Player[] {
  const load = (p: Player) => openCount(game, p.id) * 10 + (p.tookPart.includes(line.id) ? 5 : 0) + Math.min(4, p.tookPart.length / 5);
  return shuffle(people, ctx).sort((a, b) => load(a) - load(b));
}

/** De speler achter een rol. Een willekeurige rol wordt pas gevuld als hij nodig is. */
function personFor(w: WorldState, game: Game, run: Run, roleId: string, ctx: Ctx): Player | null {
  const known = run.people[roleId];
  if (known) return byId(game, known);
  const line = scriptOf(game, run);
  const role = roleIn(line, roleId);
  // Bij een losse test is er niet altijd eerst gescand
  if (!role || (role.pick !== "random" && !run.test)) return null;
  const taken = new Set(Object.values(run.people));
  const free = game.players.filter((p) => isHere(p, ctx) && !taken.has(p.id));
  const withPass = scannedRoles(line).has(roleId) ? free.filter((p) => owns(w, game, p.id, "pass")) : free;
  const [next] = byLoad(game, line, withPass.length > 0 ? withPass : free, ctx);
  if (!next) return null;
  cast(game, run, roleId, next);
  return next;
}
function cast(game: Game, run: Run, role: string, player: Player) {
  run.people[role] = player.id;
  if (!run.test && !player.tookPart.includes(run.line)) player.tookPart.push(run.line);
}

/** Waarom deze lijn nu niet kan beginnen; null als het kan */
function cannotStart(w: WorldState, game: Game, line: Line, first: Player, ctx: Ctx): string | null {
  const [problem] = problemsOf(w, line);
  if (problem) return problem.text;
  const here = game.players.filter((p) => isHere(p, ctx) || p.id === first.id);
  if (here.length < minPlayers(line)) return `Hiervoor zijn ${minPlayers(line)} spelers nodig.`;
  const scanned = scannedRoles(line);
  const hasPass = (p: Player) => owns(w, game, p.id, "pass");
  if (scanned.has(line.roles[0]!.id) && !hasPass(first)) return `${first.name} heeft nog geen ID-kaart.`;
  const need = line.roles.slice(1).filter((r) => r.pick === "random" && scanned.has(r.id)).length;
  if (here.filter((p) => p.id !== first.id && hasPass(p)).length < need) return "Te weinig spelers hebben een ID-kaart.";
  return null;
}

// ---------- starten ----------

function newRun(game: Game, line: Line, test: boolean, ctx: Ctx): Run {
  const script = `${line.id}@${line.rev}`;
  game.scripts[script] ??= structuredClone(line);
  const run: Run = { id: randomCode(8, ctx), script, line: line.id, startedAt: ctx.now, test, people: {}, quests: [] };
  game.runs.push(run);
  const over = game.runs.filter((r) => r !== run && !isRunning(r) && !r.quests.some((q) => q.unread));
  for (const old of over.slice(0, Math.max(0, game.runs.length - KEEP_RUNS))) game.runs.splice(game.runs.indexOf(old), 1);
  const used = new Set(game.runs.map((r) => r.script));
  for (const key of Object.keys(game.scripts)) if (!used.has(key)) delete game.scripts[key];
  return run;
}

/** other: wie er gescand werd toen de lijn begon */
function startRun(w: WorldState, game: Game, line: Line, first: Player, ctx: Ctx, actor?: string, other?: Player | null): Run {
  const run = newRun(game, line, false, ctx);
  cast(game, run, line.roles[0]!.id, first);
  // Vraagt de lijn zelf nog om een ID-kaart, dan komt die speler daaruit
  const met = other && line.roles.find((r, i) => i > 0 && r.pick === "scan" && !line.tasks.some((t) => targets(t, "any:").includes(r.id)));
  if (met) cast(game, run, met.id, other);
  first.began.push(line.id);
  game.played[line.id] = (game.played[line.id] ?? 0) + 1;
  // Eerst alle rollen, dan pas opdrachten: anders krijgt iemand bericht over een lijn die niet compleet is
  const begins = line.tasks.filter((t) => t.begin?.kind === "start");
  for (const t of begins) personFor(w, game, run, t.begin!.role, ctx);
  for (const t of begins) {
    const player = personFor(w, game, run, t.begin!.role, ctx);
    if (player) deal(w, game, run, t, t.begin!.role, player, t.begin!.minutes, ctx, actor);
  }
  return run;
}

/** Leidt deze opdracht, eventueel via andere, naar die andere? */
function reaches(line: Line, from: string, to: string): boolean {
  const seen = new Set<string>();
  const todo = [from];
  for (let id = todo.pop(); id !== undefined; id = todo.pop())
    for (const e of Object.values(taskOf(line, id)?.then ?? {}).flat()) if (e.do === "start" && !seen.has(e.arg)) { seen.add(e.arg); todo.push(e.arg); }
  return seen.has(to);
}
/** Zo vaak kan een opdracht terugkomen omdat de tijd om was, zonder dat er iemand iets deed */
const MAX_IDLE = 3;

/**
 * Deelt een opdracht uit. after: de opdracht waar dit het vervolg op is.
 * Dezelfde speler krijgt hem alleen opnieuw als de lijn teruggaat. Komen twee wegen samen, dan telt alleen de eerste.
 */
function deal(w: WorldState, game: Game, run: Run, task: Task, role: string, player: Player, minutes: number, ctx: Ctx, actor?: string, after?: Quest) {
  const had = run.quests.filter((q) => q.task === task.id && q.playerId === player.id);
  const back = !!after && reaches(scriptOf(game, run), task.id, after.task);
  const round = (after?.round ?? 0) + Number(back);
  // Wie een opdracht weggooit, krijgt hem niet meteen terug
  if (had.length > 0 && (after?.state === "dropped" || had.some((q) => isAlive(q) || (q.round ?? 0) >= round))) return;
  // Een kring die vanzelf rondgaat, stopt hier
  const chain = after?.chain ?? [];
  const key = `${task.id}:${player.id}`;
  const same = chain.filter((c) => c.key === key);
  if (same.length >= MAX_IDLE || same.some((c) => c.at === ctx.now)) return;
  chain.push({ key, at: ctx.now });
  // De nieuwe komt in de plaats van de oude
  run.quests = run.quests.filter((q) => !had.includes(q));
  const quest: Quest = {
    id: randomCode(8, ctx), task: task.id, role, playerId: player.id, state: "wait", at: ctx.now + minutes * MINUTE,
    until: null, tries: 0, text: "", question: "", from: "", round, chain,
  };
  run.quests.push(quest);
  if (minutes === 0) open(w, game, run, quest, ctx, actor);
}

function open(w: WorldState, game: Game, run: Run, quest: Quest, ctx: Ctx, actor?: string) {
  const task = taskOf(scriptOf(game, run), quest.task)!;
  const player = byId(game, quest.playerId);
  if (task.goal === "scan") for (const s of task.scans) for (const r of [s.by, s.what.startsWith("id:") ? s.what.slice(3) : ""]) if (r) personFor(w, game, run, r, ctx);
  Object.assign(quest, {
    state: "open", at: ctx.now, until: task.minutes && task.goal !== "read" ? ctx.now + task.minutes * MINUTE : null,
    text: fill(w, game, run, task.text, task, ctx), question: fill(w, game, run, task.question, task, ctx), from: textOf(w, "sender"),
  });
  if (task.gives && !(quest.round && player.items.includes(task.gives))) give(w, player, task.gives, ctx, false);
  if (player.id !== actor) nudge(w, game, player, "mission", ctx);
  // Alleen lezen is meteen gelukt; de tekst blijft staan tot de speler hem wegtikt
  if (task.goal === "read") {
    quest.unread = true;
    finish(w, game, run, quest, "done", null, ctx, actor);
  }
}

/** Eén melding per speler per moment. Wat er gebeurde, staat niet op het vergrendelscherm, want er kijkt vast iemand mee. */
function nudge(w: WorldState, game: Game, player: Player, kind: "mission" | "hint", ctx: Ctx) {
  const same = game.pings.find((p) => p.at === ctx.now && p.hidden && !p.sent && p.to?.[0] === player.id);
  if (!same) pushPing(game, { text: textOf(w, kind), to: [player.id], hidden: true }, ctx);
  else if (kind === "mission") same.text = textOf(w, kind);
}

// ---------- vervolg ----------

function letter(player: Player, text: string, ctx: Ctx) {
  player.letters.unshift({ at: ctx.now, text });
  player.letters.length = Math.min(player.letters.length, 20);
}
function give(w: WorldState, player: Player, id: string, ctx: Ctx, tell = true) {
  const item = itemOf(w, id);
  if (!item) return;
  player.items.push(id);
  if (!item.hidden && tell) letter(player, `Je hebt nu: ${item.name}.${item.text ? ` ${item.text}` : ""}`, ctx);
}
function take(player: Player, id: string) {
  const i = player.items.indexOf(id);
  if (i >= 0) player.items.splice(i, 1);
}

function finish(w: WorldState, game: Game, run: Run, quest: Quest, state: "done" | "failed" | "dropped", choice: string | null, ctx: Ctx, actor?: string) {
  // Lezen en te laat zijn gaan vanzelf; bij al het andere deed er iemand iets
  const late = state === "failed" && quest.until !== null && ctx.now >= quest.until;
  Object.assign(quest, { state, endedAt: ctx.now });
  const line = scriptOf(game, run);
  const task = taskOf(line, quest.task)!;
  if (task.goal !== "read" && !late) quest.chain = [];
  // Eerst kijken wat er geldt, dan pas doen: een gebeurtenis uit dit rijtje telt pas hierna
  const effects = (state === "done" ? [...(task.then.done ?? []), ...(choice ? task.then[choice] ?? [] : [])] : task.then.failed ?? []).filter((e) => (e.if ?? []).every((c) => holds(c, game, byId(game, quest.playerId), null)));
  for (const e of effects) {
    // In het vervolg is een rol eerst de speler die dit deed, zodat meer spelers dezelfde rol kunnen hebben
    const one = e.role === "*" ? null : e.role === "me" || e.role === quest.role ? byId(game, quest.playerId) : personFor(w, game, run, e.role, ctx);
    const who = e.role === "*" ? game.players.filter((p) => isHere(p, ctx)) : one ? [one] : [];
    for (const p of who) {
      switch (e.do) {
        case "start": { const next = taskOf(line, e.arg); if (next) deal(w, game, run, next, e.role === "me" || e.role === "*" ? quest.role : e.role, p, 0, ctx, actor, quest); break; }
        case "close":
          for (const q of run.quests) if (q !== quest && q.task === e.arg && q.playerId === p.id && isAlive(q)) Object.assign(q, { state: "closed", endedAt: ctx.now });
          break;
        case "event": happen(w, game, e.arg, p, ctx, actor); break;
        case "note": affect(w, game, p, e.do, fill(w, game, run, e.arg, task, ctx), ctx, actor); break;
        // Wat je de vorige keer al kreeg en nog hebt, krijg je niet dubbel
        case "give": if (!(quest.round && p.items.includes(e.arg))) affect(w, game, p, e.do, e.arg, ctx, actor); break;
        default: affect(w, game, p, e.do, e.arg, ctx, actor);
      }
    }
  }
}

/** Wat een speler krijgt of kwijtraakt, door een opdracht of door een gebeurtenis */
function affect(w: WorldState, game: Game, p: Player, what: EventDo, arg: string, ctx: Ctx, actor?: string) {
  let told = false;
  switch (what) {
    case "give": give(w, p, arg, ctx); told = !!itemOf(w, arg) && !itemOf(w, arg)!.hidden; break;
    case "take": take(p, arg); break;
    case "note": p.notes.unshift(arg); letter(p, arg, ctx); told = true; break;
    case "line": {
      const next = linesOf(w).find((l) => l.id === arg);
      if (!next?.on || p.began.includes(next.id) || p.waiting?.includes(next.id)) break;
      // Kan het nu niet, dan zodra er genoeg anderen zijn
      if (isHere(p, ctx) && canBegin(w, game, next, p, ctx)) startRun(w, game, next, p, ctx, actor);
      else (p.waiting ??= []).push(next.id);
      break;
    }
    case "team": joinTeam(w, p, arg); letter(p, endDot(`Je hoort nu bij: ${w.teams?.find((t) => t.id === arg)?.name ?? "niemand"}`), ctx); told = true; break;
    case "chip": p.chips++; addLog(p, "Je krijgt een fiche.", ctx); break;
    case "hint": { const note = giveFact(game, p, ctx); if (note) { letter(p, note, ctx); told = true; } break; }
  }
  if (told && p.id !== actor) nudge(w, game, p, "hint", ctx);
}

/** Zet de schakelaar om. by: wie dat deed; niemand als het de klok was. */
function happen(w: WorldState, game: Game, id: string, by: Player | null, ctx: Ctx, actor?: string) {
  const event = w.happenings?.find((e) => e.id === id);
  if (!event || game.happened?.[id]) return;
  (game.happened ??= {})[id] = ctx.now;
  // Een half ingevulde regel doet niets
  for (const e of event.then) if (eventProblems(w, { ...event, then: [e] }).length === 0)
    for (const p of e.who === "me" ? (by ? [by] : []) : game.players.filter((x) => x.present && (e.who === "*" || `team:${x.team}` === e.who))) affect(w, game, p, e.do, e.arg, ctx, actor);
}

// ---------- de klok ----------

/** Opent wat aan de beurt is, sluit wat te laat is, en stuurt nieuwe lijnen rond */
export function tick(w: WorldState, game: Game, ctx: Ctx) {
  if (game.talk) return;
  for (const run of [...game.runs]) for (const q of [...run.quests]) {
    if (q.state === "wait" && ctx.now >= q.at) open(w, game, run, q, ctx);
    else if (q.state === "open" && q.until !== null && ctx.now >= q.until) {
      addLog(byId(game, q.playerId), `Te laat: ${taskOf(scriptOf(game, run), q.task)!.name}.`, ctx);
      finish(w, game, run, q, "failed", null, ctx);
    }
  }
  for (const e of w.happenings ?? []) { const at = eventAt(game, e); if (at !== null && ctx.now >= at) happen(w, game, e.id, null, ctx); }
  settle(game);
  for (const p of game.players) if (p.waiting?.length && isHere(p, ctx)) for (const id of [...p.waiting]) {
    const line = linesOf(w).find((l) => l.id === id);
    const over = !line || p.began.includes(id) || (!line.repeat && !!game.played[id]);
    if (!over && !canBegin(w, game, line, p, ctx)) continue;
    p.waiting.splice(p.waiting.indexOf(id), 1);
    if (!over) startRun(w, game, line, p, ctx);
  }
  for (const p of game.players) {
    if (p.welcomed || !isHere(p, ctx)) continue;
    const line = choose(w, game, p, linesFrom(fixedOf(w).join, game, p), ctx, true);
    // Lukt het nu niet, dan zodra er genoeg anderen zijn
    if (!line && linesOf(w).some((l) => l.on && fixedOf(w).join.some((o) => o.arg === l.id))) continue;
    p.welcomed = true;
    if (line) startRun(w, game, line, p, ctx);
  }
  if (game.nextRound !== null && ctx.now >= game.nextRound) {
    const every = Math.max(1, w.every ?? 30) * MINUTE;
    // Lag de site even stil, dan komt er één ronde en geen inhaalslag
    game.nextRound += Math.ceil((ctx.now - game.nextRound + 1) / every) * every;
    sendRound(w, game, ctx);
  }
}

/** Een speler doet elke lijn één keer. Bij binnenkomst krijgt iedereen er een, ook als hij al gespeeld is. */
const canBegin = (w: WorldState, game: Game, line: Line, player: Player, ctx: Ctx, join = false) =>
  line.on && !player.began.includes(line.id) && (line.repeat || !game.played[line.id] || join) && !cannotStart(w, game, line, player, ctx);
const linesFrom = (offers: Offer[], game: Game, player: Player, other: Player | null = null) =>
  offers.filter((o) => o.get === "line" && allHold(o, game, player, other)).map((o) => o.arg);

/** Schrijft bij wie een lijn klaar heeft, zodat andere lijnen daarop kunnen wachten */
function settle(game: Game) {
  for (const r of game.runs) if (!r.over && !isRunning(r)) {
    r.over = true;
    const first = r.people[scriptOf(game, r).roles[0]!.id];
    if (first && !r.test) { const p = byId(game, first); p.finished = [...new Set([...(p.finished ?? []), r.line])]; }
  }
}

export function joinTeam(w: WorldState, player: Player, id: string) {
  if (w.teams?.some((t) => t.id === id)) player.team = id;
}

/** Een lijn die nu bij deze speler kan beginnen; liefst een nieuwe voor deze speler, en een die nog weinig gespeeld is */
function choose(w: WorldState, game: Game, player: Player, ids: string[], ctx: Ctx, join = false): Line | null {
  const fits = shuffle(linesOf(w), ctx).filter((l) => ids.includes(l.id) && canBegin(w, game, l, player, ctx, join));
  const cost = (l: Line) => (player.tookPart.includes(l.id) ? 1000 : 0) + (game.played[l.id] ?? 0);
  return fits.sort((a, b) => cost(a) - cost(b))[0] ?? null;
}

/** Een lijn die een speler zelf aanneemt op een locatie */
export function takeLine(w: WorldState, game: Game, player: Player, id: string, ctx: Ctx) {
  needOpen(game);
  if (openCount(game, player.id) >= MAX_OPEN) throw new GameError("Je hebt al genoeg te doen. Maak eerst iets af.");
  const line = linesOf(w).find((l) => l.id === id);
  if (!line || !canBegin(w, game, line, player, ctx)) throw new GameError("Er is nu niets voor je. Kom later terug.");
  startRun(w, game, line, player, ctx, player.id);
  releasePings(w, ctx);
}

/** Iedereen met minder dan vier opdrachten krijgt een nieuwe lijn, of een rol in die van een ander */
function sendRound(w: WorldState, game: Game, ctx: Ctx): number {
  const served = new Set<string>();
  const order = shuffle(game.players.filter((p) => isHere(p, ctx)), ctx).sort((a, b) => openCount(game, a.id) - openCount(game, b.id));
  for (const p of order) {
    if (served.has(p.id) || openCount(game, p.id) >= MAX_OPEN) continue;
    const line = choose(w, game, p, linesFrom(fixedOf(w).round, game, p), ctx);
    if (!line) continue;
    for (const q of startRun(w, game, line, p, ctx).quests) served.add(q.playerId);
  }
  return served.size;
}

/** Het volgende moment waarop er vanzelf iets gebeurt */
export function nextLineTime(w: WorldState, game: Game, now: number): number | null {
  if (game.talk) return null;
  const times = game.runs.flatMap((r) => r.quests).flatMap((q) => (q.state === "wait" ? [q.at] : q.state === "open" && q.until !== null ? [q.until] : []));
  for (const e of w.happenings ?? []) { const at = eventAt(game, e); if (at !== null) times.push(at); }
  // Is iedereen weg, dan hoeft het spel 's nachts niet door te tikken
  if (game.nextRound !== null && game.players.some((p) => isHere(p, { now, rand: Math.random }))) times.push(game.nextRound);
  return times.length > 0 ? Math.min(...times) : null;
}

export function stopRuns(game: Game) {
  for (const q of game.runs.flatMap((r) => r.quests)) if (isAlive(q)) q.state = "closed";
}

// ---------- spelen ----------

/** Een speler scant een kaartje. Geeft terug wat dat in de lijnen losmaakt. */
export function arrive(w: WorldState, game: Game, player: Player, code: string, ctx: Ctx): string[] {
  releasePings(w, ctx);
  if (game.talk || !player.present) return [];
  const notices: string[] = [];
  const spots = spotsAt(w, code);
  const owner = game.owners[code];
  /** Lijnen die op dit kaartje vanzelf beginnen */
  const card = w.cards.find((c) => c.code === code);
  const here = card?.kind === "place" && !card.enabled ? [] : (card?.offers ?? []).filter((o) => o.auto);
  // Eerst kijken wat er klopt, dan pas de gevolgen: één scan kan voor meer opdrachten tellen
  const hits: { run: Run; quest: Quest; task: Task; scan: Scan }[] = [];
  const targeted = new Set<Run>();
  for (const run of game.runs) for (const quest of run.quests) {
    if (quest.state !== "open") continue;
    const task = taskOf(scriptOf(game, run), quest.task)!;
    if (task.goal !== "scan") continue;
    for (const scan of task.scans) {
      const [kind, id] = [scan.what.slice(0, scan.what.indexOf(":")), scan.what.slice(scan.what.indexOf(":") + 1)];
      const right = kind === "spot" ? spots.includes(id)
        : kind === "id" ? !!owner && (id === quest.role ? quest.playerId : run.people[id]) === owner
        // Komt de opdracht terug, dan mag het dezelfde ander weer zijn
        : !!owner && owner !== player.id && (!Object.values(run.people).includes(owner) || (!!quest.round && run.people[id] === owner));
      if (!right) continue;
      if (kind === "spot") targeted.add(run);
      if ((scan.by && scan.by !== quest.role ? run.people[scan.by] : quest.playerId) !== player.id) continue;
      const missing = task.needs.filter((n) => !player.items.includes(n)).map((n) => itemOf(w, n)?.name ?? "iets");
      if (missing.length > 0) {
        if (quest.playerId === player.id) notices.push(`Je mist nog: ${missing.join(", ")}.`);
        continue;
      }
      if (kind === "any") cast(game, run, id, byId(game, owner!));
      hits.push({ run, quest, task, scan });
      break;
    }
  }
  // Opdrachten die door een scan beginnen
  const begins = game.runs.flatMap((run) => {
    const line = scriptOf(game, run);
    if (run.test) return [];
    return line.tasks.flatMap((task) => {
      const b = task.begin;
      if (b?.kind !== "scan" || !spots.includes(b.spot) || (b.item && !player.items.includes(b.item))) return [];
      if (roleIn(line, b.role)?.pick === "finder") {
        // Een vinder telt zolang er op die plek nog iets te halen valt
        const live = targeted.has(run) || (isRunning(run) && here.some((o) => o.arg === run.line));
        const insider = Object.entries(run.people).some(([r, id]) => id === player.id && roleIn(line, r)?.pick !== "finder");
        return live && !insider ? [{ run, task, role: b.role }] : [];
      }
      return run.people[b.role] === player.id ? [{ run, task, role: b.role }] : [];
    });
  });

  for (const { quest } of hits) quest.state = "done";
  for (const { run, quest, task, scan } of hits) {
    if (quest.playerId === player.id) notices.push(`Gelukt: ${task.name}.`);
    else addLog(byId(game, quest.playerId), `Gelukt: ${task.name}.`, ctx);
    finish(w, game, run, quest, "done", task.scans.length > 1 ? scan.id : null, ctx, player.id);
  }
  const before = openCount(game, player.id);
  for (const { run, task, role } of begins) {
    if (roleIn(scriptOf(game, run), role)?.pick === "finder") cast(game, run, role, player);
    deal(w, game, run, task, role, player, 0, ctx, player.id);
  }
  if (hits.length === 0 && begins.length === 0 && owner !== player.id) {
    const other = owner ? byId(game, owner) : null;
    settle(game);
    // Met een vinder erin is er maar één van tegelijk, want er is ook maar één echt voorwerp
    const ids = linesFrom(other ? fixedOf(w).pass : here, game, player, other)
      .filter((id) => !game.runs.some((r) => r.line === id && !r.test && isRunning(r) && scriptOf(game, r).roles.some((x) => x.pick === "finder")));
    const line = choose(w, game, player, ids, ctx);
    if (line) startRun(w, game, line, player, ctx, player.id, other);
  }
  if (openCount(game, player.id) > before && hits.length === 0) notices.push("Je hebt een nieuwe opdracht.");
  releasePings(w, ctx);
  return notices;
}

function findQuest(game: Game, id: string): { run: Run; quest: Quest; task: Task } {
  for (const run of game.runs) {
    const quest = run.quests.find((q) => q.id === id);
    if (quest) return { run, quest, task: taskOf(scriptOf(game, run), quest.task)! };
  }
  throw new GameError("Deze opdracht is al klaar.");
}
function mine(w: WorldState, player: Player, id: string, ctx: Ctx) {
  const game = needGame(w);
  releasePings(w, ctx);
  const found = findQuest(game, id);
  if (found.quest.playerId !== player.id || (found.quest.state !== "open" && !found.quest.unread)) throw new GameError("Deze opdracht is al klaar.");
  return { game, ...found };
}

const sameAnswer = (a: string, b: string) => bare(a) === bare(b);

export function answerQuest(w: WorldState, player: Player, id: string, answer: string, ctx: Ctx): string {
  const { game, run, quest, task } = mine(w, player, id, ctx);
  if (task.goal !== "answer") throw new GameError("Hier valt niets te antwoorden.");
  if (task.ask === "choice") {
    if (!task.options.some((o) => o.id === answer)) throw new GameError("Maak een keuze.");
    finish(w, game, run, quest, "done", answer, ctx, player.id);
    releasePings(w, ctx);
    return "Je keuze staat vast.";
  }
  if (task.ask === "who") byId(game, answer);
  else if (!plain(answer)) throw new GameError("Vul een antwoord in.");
  const right = task.ask === "who" ? run.people[task.right] === answer : task.right.split("/").some((r) => sameAnswer(r, answer));
  quest.tries++;
  const left = task.tries === null ? null : task.tries - quest.tries;
  if (!right && (left === null || left > 0)) return `Dat klopt niet.${left === null ? "" : left === 1 ? " Nog 1 poging." : ` Nog ${left} pogingen.`}`;
  finish(w, game, run, quest, right ? "done" : "failed", null, ctx, player.id);
  releasePings(w, ctx);
  return right ? "Dat klopt." : "Dat klopt niet. De opdracht is mislukt.";
}

/** Weggooien telt als mislukt, zodat de anderen verder kunnen. Alleen lezen verdwijnt gewoon. */
export function dropQuest(w: WorldState, player: Player, id: string, ctx: Ctx): string | null {
  const { game, run, quest } = mine(w, player, id, ctx);
  if (quest.unread) {
    delete quest.unread;
    return null;
  }
  finish(w, game, run, quest, "dropped", null, ctx, player.id);
  releasePings(w, ctx);
  return "Weggegooid.";
}

// ---------- weergaven ----------

function askOf(game: Game, player: Player, quest: Quest, task: Task): AskView {
  if (quest.unread) return { kind: "read" };
  const { question } = quest;
  if (task.goal === "answer") switch (task.ask) {
    case "choice": return { kind: "choice", question, options: task.options };
    case "typed": return { kind: "typed", question, digits: /^\d+$/.test(task.right) };
    case "who": return { kind: "who", question, people: game.players.filter((p) => p.present && p.id !== player.id)
      .map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)) };
  }
  const [scan] = task.scans;
  // Meer mogelijkheden: dan verraadt een aanwijzing dat er iets te kiezen valt
  if (!scan || task.scans.length > 1) return { kind: "scan", spot: null, own: false };
  const byMe = !scan.by || scan.by === quest.role;
  return { kind: "scan", spot: byMe && scan.what.startsWith("spot:") ? scan.what.slice(5) : null, own: !byMe && scan.what === `id:${quest.role}` };
}

export function questsOf(w: WorldState, game: Game, player: Player, ctx: Ctx): { quests: QuestView[]; past: QuestView[] } {
  const all = game.runs.flatMap((run) => run.quests.filter((q) => q.playerId === player.id && q.state !== "wait").map((quest) => {
    const task = taskOf(scriptOf(game, run), quest.task)!;
    const ask = askOf(game, player, quest, task);
    if (ask.kind === "scan" && ask.spot) {
      const spot = w.spots?.find((s) => s.id === ask.spot);
      ask.spot = spot ? inSentence(spotName(w, spot)) : null;
    }
    const waiting = task.goal === "scan" && task.scans.every((s) => s.by !== "" && s.by !== quest.role);
    const status: QuestStatus = quest.state !== "open" && !quest.unread ? quest.state as QuestStatus
      : quest.until !== null && quest.until - ctx.now <= LATE_AT ? "late" : ctx.now - quest.at < NEW_FOR ? "new" : waiting ? "waiting" : "busy";
    return {
      id: quest.id, title: task.name, text: quest.text, from: quest.from, status, at: quest.at, until: quest.until, clock: task.clock && quest.until !== null, ask,
      left: task.goal === "answer" && task.ask !== "choice" && task.tries !== null ? task.tries - quest.tries : null,
      needs: task.needs.flatMap((n) => itemOf(w, n) ?? []).filter((i) => !i.hidden).map((i) => ({ name: i.name, ok: player.items.includes(i.id) })),
      live: quest.state === "open" || !!quest.unread, endedAt: quest.endedAt ?? 0,
    };
  }));
  const view = ({ live: _, endedAt: __, ...q }: typeof all[number]): QuestView => q;
  return {
    quests: all.filter((q) => q.live).sort((a, b) => b.at - a.at).map(view),
    past: all.filter((q) => !q.live).sort((a, b) => b.endedAt - a.endedAt).slice(0, 40).map(view),
  };
}

/** Speelt dit kaartje nu mee in een lijn? */
export const cardBusy = (w: WorldState, code: string) => {
  const spots = spotsAt(w, code);
  return !!w.game?.runs.some((r) => r.quests.some((q) => isAlive(q) && targets(taskOf(scriptOf(w.game!, r), q.task)!, "spot:").some((s) => spots.includes(s))));
};

export function linesView(w: WorldState, ctx: Ctx) {
  const game = w.game;
  const runs = [...(game?.runs ?? [])].reverse();
  return {
    every: w.every ?? 30,
    items: w.items ?? [],
    spots: (w.spots ?? []).map((s) => ({ ...s, name: spotName(w, s), was: [s.name, ...(s.was ?? [])], now: spotCard(w, s)?.code ?? null, used: usesOf(w, s.id) })),
    teams: w.teams ?? [], stories: w.stories ?? [], fixed: fixedOf(w),
    happenings: (w.happenings ?? []).map((e) => ({ ...e, happenedAt: game?.happened?.[e.id] ?? null, at: game && !game.talk ? eventAt(game, e) : null })),
    lines: linesOf(w).map((l) => ({ ...l, by: startersOf(w, l.id), problems: problemsOf(w, l), players: minPlayers(l), played: game?.played[l.id] ?? 0 })),
    runs: [...runs.filter(isRunning), ...runs.filter((r) => !isRunning(r))].slice(0, 40).map((r) => {
      const line = scriptOf(game!, r);
      return {
        id: r.id, name: line.name, startedAt: r.startedAt, test: r.test, running: isRunning(r),
        people: line.roles.flatMap((role) => (r.people[role.id] ? [{ role: role.name, name: byId(game!, r.people[role.id]!).name }] : [])),
        quests: r.quests.map((q) => {
          const task = taskOf(line, q.task)!;
          return {
            id: q.id, title: task.name, player: byId(game!, q.playerId).name, state: q.state, at: q.at, until: q.until,
            options: q.state !== "open" || !isChoice(task) ? [] : task.goal === "answer" ? task.options
              : task.scans.map((s) => ({ id: s.id, text: scanLabel(w, line, s, q.role) })),
          };
        }),
      };
    }),
  };
}
const scanLabel = (w: WorldState, line: Line, s: Scan, role: string) => {
  const name = (id: string) => roleIn(line, id)?.name ?? "?";
  const spot = w.spots?.find((x) => `spot:${x.id}` === s.what);
  return `${name(s.by || role)} scant ${spot ? inSentence(spotName(w, spot)) : `ID-kaart van ${s.what.startsWith("id:") ? name(s.what.slice(3)) : "iemand"}`}`;
};

// ---------- beheer ----------

const lineOf = (w: WorldState, id: string): Line => {
  const line = linesOf(w).find((l) => l.id === id);
  if (!line) throw new GameError("Deze lijn bestaat niet meer.");
  return line;
};
function checkSize(w: WorldState) {
  if (linesOf(w).length > MAX_LINES) throw new GameError(`Er passen hooguit ${MAX_LINES} lijnen in het spel.`);
  if (JSON.stringify(w.lines).length > MAX_SIZE) throw new GameError("Al je lijnen samen zijn te groot. Haal er een paar weg.");
}
const needOpen = (game: Game) => { if (game.talk) throw new GameError("De dossiers zijn open. Sluit ze eerst."); };

const code = (v: unknown) => {
  const id = text(v, 40);
  if (!/^[A-Za-z0-9-]+$/.test(id)) throw new GameError("Dit heeft geen goede code.");
  return id;
};
function put<T extends { id: string }>(list: T[] | undefined, one: T, max: number, what: string): T[] {
  const i = (list ?? []).findIndex((x) => x.id === one.id);
  if (i < 0 && (list ?? []).length >= max) throw new GameError(`Er zijn al ${max} ${what}.`);
  return i < 0 ? [...(list ?? []), one] : list!.with(i, one);
}

export const linesAdmin = {
  /** Een nieuwe of aangepaste lijn. Wat al loopt, gaat door zoals het begon. */
  saveLine(w: WorldState, raw: unknown) {
    const id = text((raw as Record<string, unknown> | null)?.id, 40);
    if (!/^[A-Za-z0-9-]+$/.test(id)) throw new GameError("Deze lijn heeft geen goede code.");
    const lines = linesOf(w);
    const i = lines.findIndex((l) => l.id === id);
    // rev loopt altijd op, ook als een lijn weg is geweest
    const next = cleanLine(raw, id, Math.max(lines[i]?.rev ?? 0, ...Object.values(w.game?.scripts ?? {}).filter((s) => s.id === id).map((s) => s.rev)) + 1);
    const before = w.lines;
    w.lines = i < 0 ? [...lines, next] : lines.with(i, next);
    try {
      checkSize(w);
    } catch (e) {
      w.lines = before;
      throw e;
    }
  },
  deleteLine(w: WorldState, id: string) {
    w.lines = linesOf(w).filter((l) => l !== lineOf(w, id));
    for (const { offers } of sourcesOf({ ...w, fixed: fixedOf(w) })) for (const o of offers.filter((x) => x.get === "line" && x.arg === id)) offers.splice(offers.indexOf(o), 1);
    for (const s of w.stories ?? []) s.lines = s.lines.filter((l) => l !== id);
  },
  /** Lijnen uit een bestand. Een lijn die er al staat, wordt vervangen; al het andere blijft. */
  importLines(w: WorldState, raw: unknown, now = Date.now()) {
    const file = (raw ?? {}) as Record<string, unknown>;
    const coded = (x: Record<string, unknown>) => /^[A-Za-z0-9-]{1,40}$/.test(text(x.id, 41));
    const lines = list(file.lines, MAX_LINES).filter(coded);
    if (lines.length === 0) throw new GameError("In dit bestand staan geen lijnen.");
    const before = structuredClone({ lines: w.lines, items: w.items, spots: w.spots, teams: w.teams, stories: w.stories, happenings: w.happenings, fixed: w.fixed, cards: w.cards });
    const starts = [...list(file.starts, 400).map((s) => ({ from: text(s.from, 40), offers: cleanOffers([s.offer]) })),
      ...lines.map((l) => ({ from: oldStart(l) ?? "", offers: [lineStart(text(l.id, 40))] }))].filter((s) => s.from);
    try {
      for (const team of list(file.teams, 20).filter(coded)) linesAdmin.saveTeam(w, team);
      for (const item of list(file.items, 200).filter(coded)) linesAdmin.saveItem(w, item);
      const known = list(file.spots, 100).filter(coded).map((s): Spot => ({
        id: text(s.id, 40), name: text(s.name, 60), card: null, ...(Array.isArray(s.was) ? { was: s.was.slice(0, 10).map((n) => text(n, 60)) } : {}),
      }));
      // Oudere bestanden noemen de plekken van toen zonder ze uit te schrijven
      const added = [...known, ...EXAMPLES.filter((x) => !known.some((s) => s.id === x.id)).map((x): Spot => ({ id: x.id, name: x.name, card: null, ...(w.cards.some((c) => c.kind === "place") ? { gone: true } : {}) }))]
        .filter((s) => !w.spots?.some((x) => x.id === s.id));
      w.spots = [...(w.spots ?? []), ...added];
      for (const line of lines) linesAdmin.saveLine(w, line);
      for (const event of list(file.happenings, 40).filter(coded)) linesAdmin.saveEvent(w, event, now);
      w.spots = w.spots.filter((s) => !added.includes(s) || starts.some((x) => x.from === s.id) || usesOf(w, s.id).length > 0);
      for (const s of added) {
        s.card = w.cards.find((c) => c.kind === "place" && bare(c.name!) === bare(s.name))?.code ?? null;
        if (s.card) delete s.gone;
      }
      for (const s of starts) for (const o of s.offers) addStart(w, s.from, o);
      for (const story of list(file.stories, 40).filter(coded)) linesAdmin.saveStory(w, story);
    } catch (e) {
      Object.assign(w, before);
      throw e;
    }
  },
  saveItem(w: WorldState, raw: Record<string, unknown>) {
    const id = text(raw.id, 40);
    const items = (w.items ??= []);
    // Een ouder bestand kent deze velden niet; dan blijft staan wat er stond
    const old = items.find((x) => x.id === id);
    const icon = raw.icon === undefined ? old?.icon : firstSign(text(raw.icon, 40));
    const use = raw.use === undefined ? old?.use : text(raw.use, 300);
    const steal = raw.steal === undefined ? old?.steal : raw.steal === true;
    const item: Item = { id, name: text(raw.name, 60), text: text(raw.text, 300), hidden: raw.hidden === true, ...(icon ? { icon } : {}), ...(use ? { use } : {}), ...(steal ? { steal } : {}) };
    if (!/^[A-Za-z0-9-]+$/.test(id) || !item.name) throw new GameError("Geef de spullen een naam.");
    const i = items.findIndex((x) => x.id === id);
    if (i < 0 && items.length >= 200) throw new GameError("Er zijn al 200 spullen.");
    if (i < 0) items.push(item);
    else items[i] = item;
  },
  saveTeam(w: WorldState, raw: Record<string, unknown>) {
    const team: Team = { id: code(raw.id), name: text(raw.name, 40), text: text(raw.text, 1000) };
    if (!team.name) throw new GameError("Geef het team een naam.");
    w.teams = put(w.teams, team, 20, "teams");
  },
  deleteTeam(w: WorldState, id: string) {
    const user = whereUsed(w, id);
    if (user) throw new GameError(`Dit team wordt gebruikt in “${user}”.`);
    w.teams = (w.teams ?? []).filter((t) => t.id !== id);
    for (const p of w.game?.players ?? []) if (p.team === id) delete p.team;
  },
  setTeam(w: WorldState, playerId: string, team: string | null) {
    const player = byId(needGame(w), playerId);
    if (team === null) delete player.team;
    else joinTeam(w, player, team);
  },
  saveStory(w: WorldState, raw: Record<string, unknown>) {
    const story: Story = { id: code(raw.id), name: text(raw.name, 60), lines: [...new Set((Array.isArray(raw.lines) ? raw.lines : []).map((l) => text(l, 40)))].filter((l) => linesOf(w).some((x) => x.id === l)) };
    if (!story.name) throw new GameError("Geef de story een naam.");
    w.stories = put(w.stories, story, 40, "stories");
  },
  saveEvent(w: WorldState, raw: Record<string, unknown>, now: number) {
    const old = w.happenings?.find((e) => e.id === raw.id);
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(text(raw.time, 5)) ? text(raw.time, 5) : "";
    const event: GameEvent = {
      id: code(raw.id), name: text(raw.name, 60), time, zone: text(raw.zone, 60), since: old && old.time === time ? old.since : now,
      then: list(raw.then, 12).map((e) => ({ who: text(e.who, 60), do: oneOf(e.do, EVENT_DO), arg: text(e.arg, 400) })),
    };
    if (!event.name) throw new GameError("Geef de gebeurtenis een naam.");
    w.happenings = put(w.happenings, event, 40, "gebeurtenissen");
  },
  deleteEvent(w: WorldState, id: string) {
    const user = whereUsed(w, id);
    if (user) throw new GameError(`Deze gebeurtenis wordt gebruikt in “${user}”.`);
    w.happenings = (w.happenings ?? []).filter((e) => e.id !== id);
    delete w.game?.happened?.[id];
  },
  /** Laat een gebeurtenis nu gebeuren, of zet hem terug. Wat er al door gebeurd is, blijft. */
  setEvent(w: WorldState, id: string, on: boolean, playerId: string | null, ctx: Ctx) {
    const game = needGame(w);
    needOpen(game);
    if (!w.happenings?.some((e) => e.id === id)) throw new GameError("Deze gebeurtenis bestaat niet meer.");
    if (on) happen(w, game, id, playerId ? byId(game, playerId) : null, ctx);
    else {
      delete game.happened?.[id];
      (game.undone ??= {})[id] = ctx.now;
    }
    releasePings(w, ctx);
  },
  /** De lijnen zelf blijven */
  deleteStory(w: WorldState, id: string) {
    w.stories = (w.stories ?? []).filter((s) => s.id !== id);
  },
  /** Waar deze lijn begint. Wat er al stond, houdt zijn voorwaarden; wat niet meer genoemd is, gaat weg. */
  setStarts(w: WorldState, line: string, from: string[]) {
    const { id } = lineOf(w, line);
    fixedOf(w);
    for (const s of sourcesOf(w)) if (!from.includes(s.from))
      for (const o of s.offers.filter((x) => x.get === "line" && x.arg === id)) s.offers.splice(s.offers.indexOf(o), 1);
    for (const f of from) addStart(w, f, lineStart(id));
  },
  /** Zet een lijn achteraan in deze stories */
  addToStories(w: WorldState, line: string, stories: string[]) {
    const { id } = lineOf(w, line);
    for (const s of w.stories ?? []) if (stories.includes(s.id) && !s.lines.includes(id)) s.lines.push(id);
  },
  deleteItem(w: WorldState, id: string) {
    const user = whereUsed(w, id);
    if (user) throw new GameError(`Dit wordt gebruikt in “${user}”.`);
    w.items = (w.items ?? []).filter((i) => i.id !== id);
  },
  setSpot(w: WorldState, id: string, card: string | null) {
    const spot = w.spots?.find((s) => s.id === id);
    if (!spot) throw new GameError("Deze plek bestaat niet meer.");
    if (card !== null && !w.cards.some((c) => c.code === card && ["place", "secret", "prop"].includes(c.kind))) throw new GameError("Kies een locatie, een voorwerp of een geheime kaart.");
    const old = spotCard(w, spot);
    spot.card = card;
    if (card) delete spot.gone;
    // Verwijst er niets meer naar het oude kaartje, dan verhuizen de starts mee
    if (old && old.code !== card && !w.spots!.some((s) => s.card === old.code)) {
      for (const o of (old.offers ?? []).filter((x) => x.auto)) {
        old.offers!.splice(old.offers!.indexOf(o), 1);
        addStart(w, id, o);
      }
      if (old.kind === "place") newSpot(w, old);
    }
    handOver(w, spot);
  },
  /** Start een hele lijn, bij een gekozen speler of bij wie weinig te doen heeft */
  startLine(w: WorldState, id: string, playerId: string | null, ctx: Ctx) {
    const game = needGame(w);
    needOpen(game);
    const line = lineOf(w, id);
    const first = playerId ? byId(game, playerId) : byLoad(game, line, game.players.filter((p) => isHere(p, ctx)), ctx)[0];
    if (!first) throw new GameError("Er doet nog niemand mee.");
    const why = cannotStart(w, game, line, first, ctx);
    if (why) throw new GameError(why);
    startRun(w, game, line, first, ctx);
    releasePings(w, ctx);
  },
  /** Geeft één opdracht meteen aan een speler, om te testen */
  giveTask(w: WorldState, id: string, taskId: string, playerId: string, ctx: Ctx) {
    const game = needGame(w);
    needOpen(game);
    const line = lineOf(w, id);
    const task = taskOf(line, taskId);
    if (!task) throw new GameError("Deze opdracht bestaat niet meer.");
    const problem = problemsOf(w, line).find((p) => p.task === taskId && p.text !== "Niemand krijgt deze opdracht nog.");
    if (problem) throw new GameError(problem.text);
    const effect = line.tasks.flatMap((t) => Object.values(t.then).flat()).find((e) => e.do === "start" && e.arg === taskId);
    const run = newRun(game, line, true, ctx);
    const role = task.begin?.role ?? effect?.role ?? line.roles[0]!.id;
    const player = byId(game, playerId);
    cast(game, run, role, player);
    deal(w, game, run, task, role, player, 0, ctx);
    releasePings(w, ctx);
  },
  /** Ingrijpen: een opdracht laten lukken of mislukken */
  forceQuest(w: WorldState, id: string, key: string, ctx: Ctx) {
    const game = needGame(w);
    releasePings(w, ctx);
    const { run, quest, task } = findQuest(game, id);
    if (quest.state !== "open") throw new GameError("Deze opdracht is al klaar.");
    const choice = isChoice(task) ? [...task.options, ...task.scans].find((x) => x.id === key)?.id ?? null : null;
    if (key !== "failed" && isChoice(task) && !choice) throw new GameError("Kies welke uitkomst het wordt.");
    // Zonder scan weet het spel niet wie het is, dus kiest het iemand
    if (key !== "failed") for (const r of targets(task, "any:")) if (!run.people[r]) {
      const next = byLoad(game, scriptOf(game, run), game.players.filter((p) => isHere(p, ctx) && !Object.values(run.people).includes(p.id)), ctx)[0];
      if (!next) throw new GameError("Er is geen andere speler voor deze rol.");
      cast(game, run, r, next);
    }
    finish(w, game, run, quest, key === "failed" ? "failed" : "done", choice, ctx);
    releasePings(w, ctx);
  },
  stopRun(w: WorldState, id: string) {
    const run = needGame(w).runs.find((r) => r.id === id);
    for (const q of run?.quests ?? []) if (isAlive(q)) q.state = "closed";
  },
  roundNow(w: WorldState, ctx: Ctx) {
    const game = needGame(w);
    needOpen(game);
    if (sendRound(w, game, ctx) === 0) throw new GameError("Er is nu niemand voor een nieuwe lijn. Misschien is alles al gespeeld.");
    releasePings(w, ctx);
  },
  /** Spullen geven of afpakken */
  setItem(w: WorldState, playerId: string, item: string, on: boolean, ctx: Ctx) {
    const player = byId(needGame(w), playerId);
    if (on) give(w, player, item, ctx);
    else take(player, item);
  },
};

