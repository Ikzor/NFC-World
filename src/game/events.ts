// Events: korte ketens van opdrachten die op elkaar aansluiten. De een moet iets doen, de ander moet het zien.
// De beheerder schrijft en start ze; bij elke start kiest het spel andere spelers.
import {
  addLog, byId, cardOf, GameError, needGame, openPlaces, pushPing, randomCode, releasePings, reward, shuffle, textOf,
  type Card, type Ctx, type Game, type Player, type WorldState,
} from "./engine";
import { EVENT_EXAMPLES, MINUTE } from "./content";
import type { TaskView } from "./views";

/** go: een kaartje scannen. watch: doorgeven wie er bij een locatie scant. note: alleen een bericht. */
export type StepKind = "go" | "watch" | "note";
export const STEP_KINDS: StepKind[] = ["watch", "go", "note"];
/** Locaties die het spel bij elke start zelf kiest */
export const RANDOM_PLACES = ["?1", "?2"];
export const MAX_ROLE = 4;
const MAX_STEPS = 8;
const MAX_EVENTS = 30;
const MAX_RUNS = 10;
const KEEP_RUNS = 20;
/** Zo lang mag je na het opletten nog doorgeven wie je zag */
const REPORT_TIME = 5 * MINUTE;
/** Zoveel tijd over heet bijna te laat */
const LATE_AT = 2 * MINUTE;

export interface EventStep {
  /** Speler 1 tot 4 van dit event; 0 is iedereen, alleen bij een bericht */
  role: number;
  kind: StepKind;
  /** Begint na het begin van de vorige stap, of pas als die gelukt is */
  start: "time" | "done";
  wait: number;
  /** Kaartcode, of een van RANDOM_PLACES. Leeg bij een bericht. */
  place: string;
  minutes: number;
  text: string;
}
export interface GameEvent { id: string; name: string; steps: EventStep[] }

export interface RunStep extends EventStep {
  id: string;
  state: "wait" | "open" | "done" | "failed" | "skipped";
  playerId: string | null;
  from: string;
  openedAt: number;
  until: number;
  doneAt: number;
  /** Bij opletten: wie er in die tijd scande */
  seen: string[];
  /** Wie deze opdracht weggooide */
  passed?: string[];
}
/** Een gestart event. Een kopie, dus aanpassen in beheer verandert niets aan wat al loopt. */
export interface Run {
  id: string;
  eventId: string;
  name: string;
  startedAt: number;
  /** Speler 1, 2, enzovoort. Bij te weinig spelers begint het weer vooraan. */
  people: string[];
  steps: RunStep[];
}

const isBusy = (s: RunStep) => s.state === "wait" || s.state === "open";
export const isRunning = (r: Run) => r.steps.some(isBusy);

// ---------- schrijven ----------

/** Niemand kan op zichzelf letten, dus sommige events vragen meer spelers */
function minPlayers(steps: EventStep[]): number | null {
  const who = (s: EventStep, n: number) => (s.role - 1) % n;
  const clash = (n: number) => steps.some((a) => a.kind === "watch"
    && steps.some((b) => b.kind === "go" && b.place === a.place && who(a, n) === who(b, n)));
  // Bij meer spelers blijft een grotere groep altijd ook goed gaan zodra elke rol een eigen speler heeft
  const roles = Math.max(2, ...steps.map((s) => s.role));
  for (let n = 2; n <= roles; n++) if (!clash(n)) return n;
  return null;
}

function checkStep(w: WorldState, raw: unknown, index: number): EventStep {
  const wrong = (text: string) => new GameError(`Stap ${index + 1}: ${text}`);
  const s = (raw ?? {}) as Partial<Record<keyof EventStep, unknown>>;
  const whole = (n: unknown, min: number, max: number): n is number => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
  const kind = STEP_KINDS.find((k) => k === s.kind);
  if (!kind) throw wrong("kies wat er moet gebeuren.");
  if (!whole(s.role, kind === "note" ? 0 : 1, MAX_ROLE)) throw wrong("kies een speler.");
  if (!whole(s.wait, 0, 120)) throw wrong("wachten kan 0 tot 120 minuten.");
  if (typeof s.text !== "string" || s.text.trim() === "") throw wrong("schrijf wat de speler te lezen krijgt.");
  if (s.text.trim().length > 300) throw wrong("de tekst mag hooguit 300 tekens zijn.");
  const step: EventStep = {
    role: s.role, kind, start: index > 0 && s.start === "done" ? "done" : "time", wait: s.wait, place: "", minutes: 0, text: s.text.trim(),
  };
  if (kind === "note") return step;
  if (!whole(s.minutes, 1, 120)) throw wrong("geef 1 tot 120 minuten de tijd.");
  const card = w.cards.find((c) => c.code === s.place);
  const allowed = RANDOM_PLACES.includes(s.place as string) || card?.kind === "place" || (kind === "go" && card?.kind === "secret");
  if (!allowed) throw wrong("kies een plek.");
  return { ...step, place: s.place as string, minutes: s.minutes };
}

function checkEvent(w: WorldState, name: unknown, steps: unknown): Omit<GameEvent, "id"> {
  const clean = typeof name === "string" ? name.trim().replace(/\s+/g, " ") : "";
  if (clean.length < 1 || clean.length > 40) throw new GameError("Geef het event een naam van 1 tot 40 tekens.");
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) throw new GameError(`Een event heeft 1 tot ${MAX_STEPS} stappen.`);
  const checked = steps.map((s, i) => checkStep(w, s, i));
  if (minPlayers(checked) === null) throw new GameError("Een speler kan niet op zichzelf letten. Kies bij opletten een andere speler dan bij afleveren.");
  return { name: clean, steps: checked };
}

export function saveEvent(w: WorldState, id: string | null, name: unknown, steps: unknown, ctx: Ctx) {
  const next = checkEvent(w, name, steps);
  const events = (w.events ??= []);
  if (id === null) {
    if (events.length >= MAX_EVENTS) throw new GameError(`Je hebt al ${MAX_EVENTS} events.`);
    events.push({ id: randomCode(8, ctx), ...next });
  } else Object.assign(eventOf(w, id), next);
}

const eventOf = (w: WorldState, id: string): GameEvent => {
  const e = w.events?.find((x) => x.id === id);
  if (!e) throw new GameError("Dit event bestaat niet meer.");
  return e;
};

export function deleteEvent(w: WorldState, id: string) {
  w.events = (w.events ?? []).filter((e) => e !== eventOf(w, id));
}

/** Voorbeelden die er nog niet zijn; ze werken met elke set locaties */
export function addExamples(w: WorldState, ctx: Ctx) {
  for (const { name, steps } of EVENT_EXAMPLES)
    if (!w.events?.some((e) => e.name === name)) saveEvent(w, null, name, steps, ctx);
}

// ---------- starten ----------

/** Wie nu weinig omhanden heeft en nog weinig in events zat, gaat voor */
function choosePeople(game: Game, count: number, ctx: Ctx): string[] {
  const steps = game.runs.flatMap((r) => r.steps);
  const load = (p: Player) => steps.filter((s) => s.playerId === p.id && s.state === "open").length * 100
    + game.runs.filter((r) => r.people.includes(p.id)).length;
  return shuffle(game.players.filter((p) => p.present), ctx).sort((a, b) => load(a) - load(b)).slice(0, count).map((p) => p.id);
}

function choosePlaces(w: WorldState, steps: EventStep[], ctx: Ctx): Record<string, string> {
  const used = new Set(steps.map((s) => s.place));
  for (const code of used) {
    if (code === "" || RANDOM_PLACES.includes(code)) continue;
    const card = w.cards.find((c) => c.code === code);
    if (!card) throw new GameError("Een kaartje uit dit event bestaat niet meer. Pas het event aan.");
    if (card.kind === "place" && !card.enabled) throw new GameError(`${card.name} doet nu niet mee. Zet de locatie aan of pas het event aan.`);
  }
  const wanted = RANDOM_PLACES.filter((r) => used.has(r));
  const free = shuffle(openPlaces(w).filter((c) => !used.has(c.code)), ctx);
  if (free.length < wanted.length)
    throw new GameError(`Dit event heeft nog ${wanted.length === 1 ? "een open locatie" : `${wanted.length} open locaties`} nodig. Maak die eerst bij Kaartjes.`);
  return Object.fromEntries(wanted.map((r, i) => [r, free[i]!.code]));
}

export function startEvent(w: WorldState, id: string, ctx: Ctx) {
  const game = needGame(w);
  const event = eventOf(w, id);
  if (game.talk) throw new GameError("De dossiers zijn open. Sluit ze eerst.");
  if (game.runs.filter(isRunning).length >= MAX_RUNS) throw new GameError(`Er lopen al ${MAX_RUNS} events.`);
  const needed = minPlayers(event.steps)!;
  const people = choosePeople(game, Math.max(...event.steps.map((s) => s.role), needed), ctx);
  if (people.length < needed) throw new GameError(`Dit event heeft minstens ${needed} spelers nodig.`);
  const places = choosePlaces(w, event.steps, ctx);
  const names = (text: string, step: EventStep) => text
    .replace(/\{speler([1-4])\}/g, (_, n: string) => byId(game, people[(Number(n) - 1) % people.length]!).name)
    .replace(/(^|[.!?]\s+)?\{plek\}/g, (_, before: string | undefined) => {
      const label = step.place ? placeLabel(cardOf(w, places[step.place] ?? step.place)) : "ergens";
      return before === undefined ? inSentence(label) : before + label;
    })
    .replaceAll("{minuten}", () => String(step.minutes));
  game.runs.push({
    id: randomCode(8, ctx), eventId: event.id, name: event.name, startedAt: ctx.now, people,
    steps: event.steps.map((s) => ({
      ...s, place: places[s.place] ?? s.place, text: names(s.text, s), id: randomCode(8, ctx),
      state: "wait", playerId: null, from: "", openedAt: 0, until: 0, doneAt: 0, seen: [],
    })),
  });
  const over = game.runs.filter((r) => !isRunning(r));
  if (over.length > KEEP_RUNS) game.runs.splice(game.runs.indexOf(over[0]!), 1);
  releasePings(w, ctx);
}

export function stopRun(w: WorldState, id: string) {
  const run = needGame(w).runs.find((r) => r.id === id);
  if (!run) throw new GameError("Dit event is al klaar.");
  for (const s of run.steps) if (isBusy(s)) s.state = "skipped";
}

// ---------- verloop ----------

const placeLabel = (card: Card | undefined) => !card ? "een plek die weg is"
  : card.kind === "place" ? card.name! : `geheime kaart ${card.number}${card.place ? ` (${card.place})` : ""}`;

/** "De bar" wordt midden in een zin "de bar" */
const inSentence = (label: string) => label.replace(/^(De|Het|Een) /, (word) => word.toLowerCase());

/** Wanneer een wachtende stap mag beginnen; null zolang dat van de vorige afhangt, "never" als het niet meer kan */
function startOf(run: Run, index: number): number | null | "never" {
  const step = run.steps[index]!;
  const before = run.steps[index - 1];
  if (!before) return run.startedAt + step.wait * MINUTE;
  if (before.state === "skipped") return "never";
  if (step.start === "time") return before.state === "wait" ? null : before.openedAt + step.wait * MINUTE;
  if (before.state === "failed") return "never";
  return before.state === "done" ? before.doneAt + step.wait * MINUTE : null;
}

function openStep(w: WorldState, game: Game, run: Run, step: RunStep, ctx: Ctx) {
  Object.assign(step, { openedAt: ctx.now, from: textOf(w, "sender") });
  if (step.role > 0) {
    const slot = (step.role - 1) % run.people.length;
    let player = byId(game, run.people[slot]!);
    if (!player.present) {
      // Naar huis: een ander neemt het over
      const [next] = choosePeople(game, game.players.length, ctx).filter((id) => !run.people.includes(id));
      if (!next) { step.state = "failed"; return; }
      run.people[slot] = next;
      player = byId(game, next);
    }
    step.playerId = player.id;
    if (step.kind === "note") player.notes.unshift(step.text);
  }
  if (step.kind === "note") {
    Object.assign(step, { state: "done", doneAt: ctx.now });
    pushPing(game, { text: step.text, to: step.playerId ? [step.playerId] : undefined }, ctx);
    return;
  }
  hand(w, game, step, ctx);
}

/** Geeft een stap aan de gekozen speler; de tijd begint dan te lopen */
function hand(w: WorldState, game: Game, step: RunStep, ctx: Ctx) {
  Object.assign(step, { state: "open", openedAt: ctx.now, until: ctx.now + step.minutes * MINUTE, seen: [] });
  // Op het vergrendelscherm staat niet wat de opdracht is, want er kijkt vast iemand mee
  pushPing(game, { text: textOf(w, "mission"), to: [step.playerId!], hidden: true }, ctx);
}

const deadline = (s: RunStep) => s.until + (s.kind === "watch" ? REPORT_TIME : 0);

/** Opent stappen die aan de beurt zijn en sluit wat te laat is */
export function advanceRuns(w: WorldState, game: Game, ctx: Ctx) {
  for (const run of game.runs) run.steps.forEach((step, i) => {
    if (step.state === "open" && ctx.now >= deadline(step)) {
      step.state = "failed";
      if (step.kind === "watch") {
        addLog(byId(game, step.playerId!), `Je gaf niet op tijd door wie je zag bij ${inSentence(labelOf(w, step))}.`, ctx);
        unseen(w, game, run, step, null, ctx);
      } else addLog(byId(game, step.playerId!), `Te laat. ${labelOf(w, step)} had je nodig.`, ctx);
    }
    if (step.state !== "wait") return;
    const at = startOf(run, i);
    if (at === "never") step.state = "skipped";
    else if (at !== null && ctx.now >= at) openStep(w, game, run, step, ctx);
  });
}

/** Het volgende moment waarop er in een event iets gebeurt */
export function nextRunTime(game: Game): number | null {
  const times = game.runs.flatMap((run) => run.steps.flatMap((s, i) => {
    if (s.state === "open") return [deadline(s)];
    const at = s.state === "wait" ? startOf(run, i) : null;
    return typeof at === "number" ? [at] : [];
  }));
  return times.length > 0 ? Math.min(...times) : null;
}

const labelOf = (w: WorldState, s: RunStep) => placeLabel(w.cards.find((c) => c.code === s.place));

/** Vertelt wie hier iets deed of het gezien is. Ongezien blijven levert een fiche op. */
function unseen(w: WorldState, game: Game, run: Run, watch: RunStep, caught: string | null, ctx: Ctx) {
  const doers = new Set(run.steps.filter((s) => s.kind === "go" && s.state === "done" && s.place === watch.place).map((s) => s.playerId!));
  for (const id of doers) {
    const player = byId(game, id);
    if (id === caught) addLog(player, `Je bent gezien bij ${inSentence(labelOf(w, watch))}. Iemand heeft je naam doorgegeven.`, ctx);
    else {
      player.chips++;
      addLog(player, `Niemand heeft je naam doorgegeven bij ${inSentence(labelOf(w, watch))}. Je krijgt een fiche.`, ctx);
    }
  }
}

/** Een speler scant een kaartje. Geeft terug wat dat in de events losmaakt. */
export function arrive(w: WorldState, game: Game, player: Player, code: string, ctx: Ctx): string[] {
  releasePings(w, ctx);
  const notices: string[] = [];
  for (const step of game.runs.flatMap((r) => r.steps)) {
    if (step.state !== "open" || step.place !== code || ctx.now >= step.until) continue;
    if (step.kind === "watch" && step.playerId !== player.id && !step.seen.includes(player.id)) step.seen.push(player.id);
    if (step.kind === "go" && step.playerId === player.id) {
      Object.assign(step, { state: "done", doneAt: ctx.now });
      notices.push(`Opdracht gelukt. ${reward(w, game, player, ctx)}`.trim());
    }
  }
  if (notices.length > 0) releasePings(w, ctx);
  return notices;
}

/** Doorgeven wie je zag; null is niemand. Eén keer per opdracht. */
export function reportSeen(w: WorldState, player: Player, id: string, who: string | null, ctx: Ctx): string {
  const game = needGame(w);
  releasePings(w, ctx);
  const run = game.runs.find((r) => r.steps.some((s) => s.id === id));
  const step = run?.steps.find((s) => s.id === id);
  if (!run || !step || step.kind !== "watch" || step.state !== "open" || step.playerId !== player.id)
    throw new GameError("Deze opdracht is al klaar.");
  if (who === null && ctx.now < step.until) throw new GameError("De tijd is nog niet om. Er kan nog iemand komen.");
  if (who === player.id) throw new GameError("Jezelf aangeven is moedig, maar het helpt niet.");
  const right = who === null ? step.seen.length === 0 : step.seen.includes(byId(game, who).id);
  Object.assign(step, { state: right ? "done" : "failed", doneAt: ctx.now });
  unseen(w, game, run, step, right ? who : null, ctx);
  const message = right ? `Dat klopt. ${reward(w, game, player, ctx)}`.trim() : "Dat klopt niet. Iemand is je te slim af geweest.";
  addLog(player, message, ctx);
  releasePings(w, ctx);
  return message;
}

/** Weggooien. Een ander neemt de opdracht over, zodat het event niet stilvalt. */
export function dropTask(w: WorldState, player: Player, id: string, ctx: Ctx): string {
  const game = needGame(w);
  releasePings(w, ctx);
  const run = game.runs.find((r) => r.steps.some((s) => s.id === id));
  const step = run?.steps.find((s) => s.id === id);
  if (!run || !step || step.state !== "open" || step.playerId !== player.id) throw new GameError("Deze opdracht is al klaar.");
  addLog(player, `Weggegooid: ${step.text}`, ctx);
  (step.passed ??= []).push(player.id);
  // Is de tijd om, dan valt er voor een ander niets meer te zien
  const next = ctx.now >= step.until ? undefined
    : choosePeople(game, game.players.length, ctx).find((p) => !run.people.includes(p) && !step.passed!.includes(p));
  if (next) {
    run.people[(step.role - 1) % run.people.length] = next;
    step.playerId = next;
    hand(w, game, step, ctx);
  } else {
    step.state = "failed";
    if (step.kind === "watch") unseen(w, game, run, step, null, ctx);
  }
  releasePings(w, ctx);
  return "Weggegooid. Je leest de opdracht terug in je logboek.";
}

// ---------- weergaven ----------

export const tasksOf = (w: WorldState, game: Game, player: Player, ctx: Ctx): TaskView[] =>
  game.runs.flatMap((r) => r.steps).filter((s) => s.state === "open" && s.playerId === player.id && ctx.now < deadline(s)).reverse()
    .map((s) => ({
      status: s.until - ctx.now <= LATE_AT ? "late" as const : ctx.now - s.openedAt < MINUTE ? "new" as const : "busy" as const,
      id: s.id, kind: s.kind as TaskView["kind"], text: s.text, place: inSentence(labelOf(w, s)), from: s.from, until: s.until, over: ctx.now >= s.until,
      people: s.kind !== "watch" ? [] : game.players.filter((p) => p.present && p.id !== player.id)
        .map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    }));

/** Zonder namen, zodat de beheerder zelf kan meespelen */
export const eventsView = (w: WorldState) => ({
  events: (w.events ?? []).map((e) => ({ ...e, players: minPlayers(e.steps) ?? 2 })),
  runs: (w.game?.runs ?? []).slice(-10).reverse().map((r) => ({
    id: r.id, name: r.name, startedAt: r.startedAt, running: isRunning(r), steps: r.steps.map(({ kind, state }) => ({ kind, state })),
  })),
});
