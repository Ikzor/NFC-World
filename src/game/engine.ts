// Alle spelregels. Geen netwerk, opslag of klok: tijd en toeval komen binnen via Ctx,
// zodat elke regel te testen is.
import {
  CODENAME_FIRST, CODENAME_LAST, FACT_KEYS, FACTS, MINUTE, PLACE_ACTIONS, PLACES, TEXT_KEYS, TEXTS, type FactKey, type PlaceAction, type TextKey,
} from "./content";
import {
  addExamples, advanceRuns, arrive, deleteEvent, eventsView, isRunning, nextRunTime, saveEvent, startEvent, stopRun, tasksOf, type GameEvent, type Run,
} from "./events";
import type { AdminView, CardView, MeView, MissionStatus, MissionView } from "./views";

export type CardKind = "game" | "pass" | "secret" | "place" | "door";
export type SecretContent = "hint" | "picklock" | "none";
export type MissionType = "contact" | "intercept" | "search" | "regular" | "shadow" | "word" | "toast";

const LOCKER_BLOCK = 15 * MINUTE;
const PASS_BLOCK = 5 * MINUTE;
const PASS_TRIES = 3;
const MAX_PLAYERS = 60;
const MAX_DEVICES = 3;
const MAX_PINGS = 50;
const MAX_CARDS = 200;
const MAX_BOOK = 500;
/** Zo lang heet een missie nieuw */
const NEW_FOR = 10 * MINUTE;
/** Genoeg om met een klein groepje te beginnen; de rest komt erbij als er meer gasten zijn */
const FIRST_PASSES = 4;
const TESTERS = ["Test Anna", "Test Bram", "Test Chris", "Test Dewi"];
const START_CHIPS = 2;
const CHIP_EVERY = 15 * MINUTE;
const BUSY_WINDOW = 30 * MINUTE;
const MEET_WINDOW = 2 * MINUTE;
const TOAST_WINDOW = 2 * MINUTE;
const TOAST_SIZE = 3;
/** Zo lang blijft een gewist of vermomd spoor zo als je de pagina opnieuw opent */
const HIDDEN_FOR = 10 * MINUTE;
const SHADOW_BLOCK = 5 * MINUTE;
const LARGE_GROUP = 20;

export interface Ctx {
  now: number;
  /** Getal van 0 tot 1 */
  rand: () => number;
}

export interface Card {
  code: string;
  kind: CardKind;
  number: number;
  written: boolean;
  /** Hint over de verstopplek (geheime kaart) */
  place: string;
  content: SecretContent;
  /** Alleen bij een locatie */
  name?: string;
  action?: PlaceAction;
  enabled?: boolean;
  /** Eigen tekst: bij een locatie de omschrijving, bij een geheime kaart wat je leest als je hem vindt */
  story?: string;
}

/** Per speler en locatie alleen het laatste bezoek */
export interface Visit {
  code: string;
  playerId: string;
  at: number;
  trace: "visible" | "wiped" | "disguised";
  /** Valse codenaam bij een vermomming */
  alias?: string;
  hiddenAt?: number;
}

export interface Player {
  id: string;
  token: string;
  recovery: string;
  name: string;
  present: boolean;
  /** Testspeler: de beheerder mag als deze speler spelen */
  test?: boolean;
  /** Verstopte de geheime kaarten en krijgt daarom liever geen zoekmissie */
  knowsPlaces: boolean;
  cover: Record<FactKey, string>;
  factOffset: number;
  codename: string;
  picklocks: number;
  secretsSeen: string[];
  notes: string[];
  log: { at: number; text: string }[];
  /** Spelers van wie je het kluisje hebt opengebroken */
  cracked: string[];
  /** Spelers van wie je de pas scande met de juiste codenaam */
  met: string[];
  vaultBlocks: Record<string, number>;
  passTries: Record<string, { count: number; until: number }>;
  chips: number;
  disguises: number;
  /** Vanaf wanneer je weer aan de roulettetafel mag */
  chipAt: number;
  /** Kaartcode -> wanneer je de actie daar het laatst deed */
  used: Record<string, number>;
}

export interface Mission {
  id: string;
  /** Bij welke missieping hij hoort */
  wave: number;
  /** Wie de missie ondertekende; een latere afzender verandert dat niet */
  from?: string;
  playerId: string;
  type: MissionType;
  contactId: string | null;
  candidates: string[];
  secretCode: string | null;
  assignedAt: number;
  bonusHints: number;
  reportedGone: boolean;
  done: boolean;
  /** Weggegooid door de speler; terug te halen in het menu */
  dropped?: boolean;
  /** Je had dit al gedaan voordat de missie kwam */
  known?: boolean;
  /** Een ander was eerder bij je contact */
  beatenBy?: string;
  /** Stamgast: de locaties */
  places?: string[];
  /** Schaduw en wachtwoord: om wie het gaat */
  targetId?: string;
  /** Schaduw: tot wanneer je niet mag antwoorden */
  blockedUntil?: number;
  /** Wachtwoord: het woord. Proost: de held */
  word?: string;
  /** Wachtwoord: wacht op bevestiging van het doelwit */
  claimed?: boolean;
  /** Proost: spelerId -> wanneer de pas gescand is */
  toasts?: Record<string, number>;
}

export interface Game {
  id: string;
  hintMinutes: number;
  /** Aantal missiepings tot nu toe; iedereen krijgt er per ping één */
  wave: number;
  /** De dossiers zijn open: tijd om na te praten. Het spel zelf loopt door. */
  talk: boolean;
  players: Player[];
  missions: Mission[];
  /** "missieping:contactId" -> wie er het eerst was */
  deliveries: Record<string, string>;
  /** "inbreker:eigenaar" -> de vraag die nu openstaat */
  vaultQuestions: Record<string, { fact: FactKey; options: string[] }>;
  /** kaartcode -> spelerId */
  owners: Record<string, string>;
  visits: Visit[];
  letters: { code: string; at: number; text: string }[];
  /** "spelerId:spelerId" van ontmoetingen in de tuin */
  meets: string[];
  pings: Ping[];
  /** Gestarte events, oudste eerst */
  runs: Run[];
  /** pushadres -> van wie en hoe te versleutelen; één telefoon heeft er één */
  push: Record<string, { playerId: string; p256dh: string; auth: string }>;
}

export type PingKind = "text" | "mission" | "hint";

/** Bericht dat iedereen tegelijk krijgt */
export interface Ping {
  id: string;
  kind: PingKind;
  /** Wie de afzender was toen het bericht wegging */
  from?: string;
  /** Komt na zoveel minuten terug, nog zoveel keer */
  repeat: { minutes: number; left: number } | null;
  at: number;
  text: string;
  /** Alleen voor deze spelers; anders voor iedereen */
  to?: string[];
  /** Alleen een melding: op de spelpagina staat de opdracht zelf al */
  hidden?: boolean;
  sent: boolean;
  /** Pushadressen die nog aan de beurt zijn */
  queue: string[];
  reached: number;
  failed: number;
}

export interface WorldState {
  cards: Card[];
  game: Game | null;
  /** Wat de beheerder aan het verhaal heeft veranderd; blijft staan bij een nieuw spel */
  texts?: Partial<Record<TextKey, string>>;
  /** Zelf geschreven events; blijven ook staan bij een nieuw spel */
  events?: GameEvent[];
  /** Het gastenboek; blijft ook staan bij een nieuw spel */
  book?: { at: number; name: string; text: string }[];
}

/** Fout met een tekst die de speler mag zien */
export class GameError extends Error {}

export const emptyWorld = (): WorldState => ({ cards: [], game: null });

/** Tot 0.11 was de kluis een eigen soort kaartje. De code blijft gelijk, dus beschreven kaartjes blijven werken. */
function vaultToLockers(w: WorldState) {
  const old = w.cards.filter((c) => (c.kind as string) === "vault");
  if (old.length === 0) return;
  for (const card of old) {
    const name = nextLockersName(w);
    Object.assign(card, { kind: "place", number: nextNumber(w, "place"), name, action: "lockers", enabled: true });
  }
  // Alle kluiskaarten deelden één bezoekerslijst
  const code = old[0]!.code;
  for (const v of w.game?.visits ?? []) if (v.code === "vault") v.code = code;
  for (const m of w.game?.missions ?? []) m.places &&= m.places.map((c) => (c === "vault" ? code : c));
}

/** Zet een spel uit een oudere versie om. Tot 0.8 waren er rondes, met per ronde een codenaam en een opdracht. */
export function upgrade(w: WorldState, ctx: Ctx): WorldState {
  vaultToLockers(w);
  // Tot 0.10 waren er geen events
  if (w.game) w.game.runs ??= [];
  if (!w.game || w.game.wave !== undefined) return w;
  type OldPlayer = Player & { codenames?: Record<number, string> };
  const old = w.game as Game & { round?: number; finished?: boolean };
  const game: Game = {
    id: old.id, hintMinutes: old.hintMinutes, wave: old.round ? 1 : 0, talk: !!old.finished,
    players: [], missions: [], deliveries: {}, vaultQuestions: {}, owners: old.owners, visits: [], letters: old.letters ?? [],
    meets: [], runs: [], pings: (old.pings ?? []).map((p) => ({ ...p, kind: "text" as const, repeat: null })), push: old.push ?? {},
  };
  for (const { codenames = {}, ...p } of old.players as OldPlayer[]) {
    delete (p as { score?: number }).score;
    game.players.push({
      ...p, codename: codenames[old.round ?? 0] ?? newCodename(game, ctx), cracked: [], met: [],
      chips: p.chips ?? START_CHIPS, disguises: p.disguises ?? 0, chipAt: p.chipAt ?? 0, used: {},
    });
  }
  w.game = game;
  return w;
}

// ---------- verhaal ----------

export const textOf = (w: WorldState, key: TextKey): string => w.texts?.[key] ?? TEXTS[key].value;
const linesOf = (w: WorldState, key: TextKey) => textOf(w, key).split("\n");
const withName = (text: string, name: string) => text.replaceAll("{naam}", () => name);

/** Wat elke telefoon mag weten, ook voor het aanmelden */
export const publicTexts = (w: WorldState) => ({
  sender: textOf(w, "sender"), title: textOf(w, "title"), intro: textOf(w, "intro"), quiet: textOf(w, "quiet"),
  talk: linesOf(w, "talk"), end: textOf(w, "end"),
});

// ---------- hulpjes ----------

const pick = <T>(list: T[], ctx: Ctx): T => {
  if (list.length === 0) throw new Error("pick uit lege lijst");
  return list[Math.floor(ctx.rand() * list.length)]!;
};

export const shuffle = <T>(list: T[], ctx: Ctx): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

// Zonder tekens die op elkaar lijken (0/o, 1/l/i)
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const randomCode = (length: number, ctx: Ctx) =>
  Array.from({ length }, () => ALPHABET[Math.floor(ctx.rand() * ALPHABET.length)]).join("");

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase();

export const needGame = (w: WorldState): Game => {
  if (!w.game) throw new GameError("Er loopt nog geen spel. Vraag de gastheer of gastvrouw om er een te starten.");
  return w.game;
};
export const byId = (game: Game, id: string): Player => {
  const p = game.players.find((x) => x.id === id);
  if (!p) throw new GameError("Deze speler bestaat niet.");
  return p;
};
export const cardOf = (w: WorldState, code: string): Card => {
  const c = w.cards.find((x) => x.code === code);
  if (!c) throw new GameError("Dit kaartje hoort niet bij het spel.");
  return c;
};
const owns = (w: WorldState, game: Game, playerId: string, kind: CardKind) =>
  w.cards.some((c) => c.kind === kind && game.owners[c.code] === playerId);

export const addLog = (p: Player, text: string, ctx: Ctx) => {
  p.log.unshift({ at: ctx.now, text });
  p.log.length = Math.min(p.log.length, 30);
};

const presentCount = (game: Game) => game.players.filter((p) => p.present).length;

const key = (a: number | string, b: string) => `${a}:${b}`;

function newCodename(game: Game, ctx: Ctx): string {
  const used = new Set(game.players.map((p) => p.codename));
  const free = CODENAME_FIRST.flatMap((a) => CODENAME_LAST.map((b) => a + b)).filter((n) => !used.has(n));
  return pick(free, ctx);
}

/** Kies een feit dat zo weinig mogelijk spelers al hebben */
function rarestFact(game: Game, fact: FactKey, ctx: Ctx): string {
  const count = (v: string) => game.players.filter((p) => p.cover[fact] === v).length;
  const options = FACTS[fact].options;
  const least = Math.min(...options.map(count));
  return pick(options.filter((v) => count(v) === least), ctx);
}

/** Feit 0 en 1 gaan als aanwijzing naar wie je zoekt */
const factFor = (p: Player, index: number): FactKey => FACT_KEYS[(p.factOffset + index) % FACT_KEYS.length]!;

const factView = (p: Player, fact: FactKey) => ({ label: FACTS[fact].label, value: p.cover[fact] });

// ---------- spelers ----------

export function join(w: WorldState, code: string, rawName: string, ctx: Ctx): Player {
  const game = needGame(w);
  if (cardOf(w, code).kind !== "game") throw new GameError("Meld je aan met de gamekaart bij de deur.");
  if (game.players.length >= MAX_PLAYERS) throw new GameError("Het spel zit vol.");
  const name = rawName.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 20) throw new GameError("Vul een naam in van 1 tot 20 tekens.");
  if (game.players.some((p) => p.name.toLowerCase() === name.toLowerCase()))
    throw new GameError("Die naam is al bezet. Was jij dat? Gebruik dan je herstelcode.");

  const player: Player = {
    id: randomCode(8, ctx),
    token: randomCode(32, ctx),
    recovery: randomCode(6, ctx).toUpperCase(),
    name,
    present: true,
    knowsPlaces: false,
    cover: { drink: rarestFact(game, "drink", ctx), city: rarestFact(game, "city", ctx), pet: rarestFact(game, "pet", ctx) },
    factOffset: Math.floor(ctx.rand() * 3),
    codename: newCodename(game, ctx),
    picklocks: 0,
    secretsSeen: [],
    notes: [],
    log: [],
    cracked: [],
    met: [],
    vaultBlocks: {},
    passTries: {},
    chips: START_CHIPS,
    disguises: 0,
    chipAt: 0,
    used: {},
  };
  game.players.push(player);
  return player;
}

export function recover(w: WorldState, code: string): Player {
  const wanted = code.replace(/\s/g, "").toUpperCase();
  const p = needGame(w).players.find((x) => x.recovery === wanted);
  if (!p) throw new GameError("Deze herstelcode klopt niet.");
  return p;
}

export function claimCard(w: WorldState, player: Player, code: string): string {
  const game = needGame(w);
  const card = cardOf(w, code);
  if (card.kind !== "pass") throw new GameError("Dit kaartje kun je niet pakken.");
  if (game.owners[code]) throw new GameError("Dit kaartje is al van iemand.");
  if (owns(w, game, player.id, "pass")) throw new GameError("Je hebt al een pas.");
  game.owners[code] = player.id;
  return "Dit is nu jouw pas. Hou hem bij je.";
}

export function setPresent(w: WorldState, player: Player, present: boolean, ctx: Ctx) {
  const game = needGame(w);
  player.present = present;
  if (present) return;
  // De jagers op deze speler krijgen samen een nieuw contact
  for (const m of game.missions.filter((m) => isOpen(m) && !m.claimed && m.targetId === player.id)) {
    game.missions.splice(game.missions.indexOf(m), 1);
    addLog(byId(game, m.playerId), "Je doelwit is vertrokken. Die missie vervalt.", ctx);
  }
  const hunters = openMissionsOn(game, player.id);
  const shared = eligibleContacts(w, game, [player.id])
    .filter((p) => hunters.every((m) => m.playerId !== p.id && !huntedBefore(game, m.playerId, p.id)));
  const next = shared.length > 0 ? bestContact(game, shared, ctx) : null;
  for (const m of hunters) {
    moveMission(w, game, m, next, ctx);
    addLog(byId(game, m.playerId), "Je contact is vertrokken. Je missie is aangepast.", ctx);
  }
}

/** Naar huis: de pas is weer vrij voor een ander */
function goHome(w: WorldState, player: Player, ctx: Ctx): string {
  const game = needGame(w);
  const hadPass = owns(w, game, player.id, "pass");
  setPresent(w, player, false, ctx);
  for (const [code, owner] of Object.entries(game.owners)) if (owner === player.id) delete game.owners[code];
  return hadPass ? "Je bent afgemeld. Leg je pas terug, dan kan een ander hem gebruiken." : "Je bent afgemeld.";
}

export function leave(w: WorldState, player: Player, code: string, ctx: Ctx): string {
  if (cardOf(w, code).kind !== "door") throw new GameError("Afmelden kan met de uitlogkaart bij de deur.");
  if (!player.present) throw new GameError("Je was al afgemeld.");
  return goHome(w, player, ctx);
}

// ---------- berichten ----------

export function subscribePush(w: WorldState, player: Player, sub: { endpoint: string; p256dh: string; auth: string }) {
  const { push } = needGame(w);
  push[sub.endpoint] = { playerId: player.id, p256dh: sub.p256dh, auth: sub.auth };
  const mine = Object.keys(push).filter((e) => push[e]!.playerId === player.id);
  for (const old of mine.filter((e) => e !== sub.endpoint).slice(0, -(MAX_DEVICES - 1))) delete push[old];
}

/** Verstuurt wat aan de beurt is: spelers zien het meteen, de pushadressen gaan in de wachtrij. */
export function releasePings(w: WorldState, ctx: Ctx) {
  const game = w.game;
  if (!game) return;
  advanceRuns(w, game, ctx);
  for (const ping of [...game.pings]) {
    if (ping.sent || ping.at > ctx.now) continue;
    ping.sent = true;
    ping.from = textOf(w, "sender");
    // Pas nu, want het verhaal kan veranderd zijn sinds hij is klaargezet
    if (ping.kind !== "text") ping.text = textOf(w, ping.kind);
    ping.queue = Object.entries(game.push).filter(([, s]) => byId(game, s.playerId).present && (!ping.to || ping.to.includes(s.playerId))).map(([e]) => e);
    if (ping.kind === "mission") game.wave++;
    if (ping.kind === "hint") for (const p of game.players.filter((p) => p.present)) hintFor(w, game, p, ctx);
    if (ping.repeat && ping.repeat.left > 0) {
      const { minutes, left } = ping.repeat;
      // Lag de site even stil, dan komt er één ping en geen inhaalslag
      const at = Math.max(ping.at, ctx.now - minutes * MINUTE + 1) + minutes * MINUTE;
      game.pings.push({ ...ping, id: randomCode(8, ctx), at, sent: false, queue: [], reached: 0, failed: 0, repeat: { minutes, left: left - 1 } });
    }
  }
}

/** Een bericht dat het spel zelf meteen verstuurt */
export function pushPing(game: Game, ping: Pick<Ping, "text" | "to" | "hidden">, ctx: Ctx) {
  game.pings.push({ id: randomCode(8, ctx), kind: "text", at: ctx.now, repeat: null, sent: false, queue: [], reached: 0, failed: 0, ...ping });
  const old = game.pings.filter((p) => p.to && p.sent && p.queue.length === 0);
  if (old.length > MAX_PINGS) game.pings.splice(game.pings.indexOf(old[0]!), 1);
}

/** Liefst over een verstopte kaart die nog bijna niemand heeft */
function hintFor(w: WorldState, game: Game, player: Player, ctx: Ctx) {
  const riddle = (c: Card) => `Ergens ligt nog iets. ${c.place}`;
  const found = (c: Card) => game.players.filter((p) => p.secretsSeen.includes(c.code)).length;
  const hidden = w.cards.filter((c) => c.kind === "secret" && c.place.trim() !== ""
    && !player.secretsSeen.includes(c.code) && !player.notes.includes(riddle(c)));
  if (hidden.length > 0 && !player.knowsPlaces) {
    const least = Math.min(...hidden.map(found));
    player.notes.unshift(riddle(pick(hidden.filter((c) => found(c) === least), ctx)));
  } else if (!giveHint(game, player, ctx)) giveFact(game, player, ctx);
}

/** Haalt de volgende adressen uit de wachtrij. Eruit voor het versturen, want liever niet dan dubbel. */
export function takePushes(w: WorldState, max: number): { pingId: string; text: string; from: string; sub: { endpoint: string; p256dh: string; auth: string } }[] {
  const game = w.game;
  const out: ReturnType<typeof takePushes> = [];
  for (const ping of game?.pings ?? [])
    for (const endpoint of ping.queue.splice(0, max - out.length)) {
      const s = game!.push[endpoint];
      if (s) out.push({ pingId: ping.id, text: ping.text, from: ping.from ?? textOf(w, "sender"), sub: { endpoint, p256dh: s.p256dh, auth: s.auth } });
    }
  return out;
}

export function recordPush(w: WorldState, pingId: string, endpoint: string, result: "ok" | "gone" | "failed") {
  const ping = w.game?.pings.find((p) => p.id === pingId);
  if (!ping) return; // er is intussen een nieuw spel
  if (result === "ok") ping.reached++;
  else ping.failed++;
  if (result === "gone") delete w.game!.push[endpoint];
}

/** Wanneer er weer iets te versturen valt; null als er niets klaarstaat */
export function nextPing(w: WorldState, now: number): number | null {
  const pings = w.game?.pings ?? [];
  if (pings.some((p) => p.queue.length > 0)) return now;
  const times = pings.filter((p) => !p.sent).map((p) => p.at);
  const run = w.game && nextRunTime(w.game);
  if (typeof run === "number") times.push(run);
  return times.length > 0 ? Math.max(now, Math.min(...times)) : null;
}

// ---------- missies ----------

const isOpen = (m: Mission) => !m.done && !m.dropped;
const openMissionsOn = (game: Game, contactId: string) =>
  game.missions.filter((m) => isOpen(m) && m.contactId === contactId);

/** Een codenaam blijft gelijk, dus op dezelfde persoon jagen is één keer leuk */
const huntedBefore = (game: Game, hunterId: string, contactId: string) =>
  game.missions.some((m) => m.playerId === hunterId && m.contactId === contactId);

/** Alleen wie er is en een pas heeft, kan een contact zijn */
const eligibleContacts = (w: WorldState, game: Game, exclude: string[]) =>
  // Zonder kluisjes is een codenaam met zijn tweeën niet te vinden
  !canBreakIn(w) && presentCount(game) < 3 ? [] : game.players.filter((p) => p.present && !exclude.includes(p.id) && owns(w, game, p.id, "pass"));

const huntType = (w: WorldState, ctx: Ctx) => (canBreakIn(w) && ctx.rand() < 0.5 ? "intercept" : "contact");

/** Liefst iemand die nog geen contact is en nog weinig is geweest */
function bestContact(game: Game, options: Player[], ctx: Ctx): Player {
  const weight = (p: Player) => {
    const delivered = game.deliveries[key(game.wave, p.id)] ? 10_000 : 0;
    const busy = game.missions.filter((m) => m.wave === game.wave && m.contactId === p.id && !m.dropped).length * 100;
    const before = new Set(game.missions.filter((m) => m.contactId === p.id).map((m) => m.wave)).size;
    return delivered + busy + before;
  };
  const least = Math.min(...options.map(weight));
  return pick(options.filter((p) => weight(p) === least), ctx);
}

function candidatesFor(game: Game, hunterId: string, contact: Player, ctx: Ctx): string[] {
  const others = game.players.filter((p) => p.present && p.id !== hunterId && p.id !== contact.id);
  const size = presentCount(game) >= 12 ? 5 : 3;
  return shuffle([contact, ...shuffle(others, ctx).slice(0, size - 1)], ctx).map((p) => p.id);
}

function searchCard(w: WorldState, game: Game, player: Player, ctx: Ctx): Card | null {
  const usable = w.cards.filter((c) => c.kind === "secret" && c.place.trim() !== "");
  const searchedBefore = (c: Card) => game.missions.some((m) => m.playerId === player.id && m.secretCode === c.code);
  // Al gevonden mag ook: dan telt dat meteen mee
  const fresh = usable.filter((c) => !searchedBefore(c));
  return fresh.length > 0 ? pick(fresh, ctx) : null;
}

const newMission = (game: Game, player: Player, type: MissionType, ctx: Ctx): Mission => ({
  id: randomCode(8, ctx), wave: game.wave, playerId: player.id, type, contactId: null, candidates: [], secretCode: null,
  assignedAt: ctx.now, bonusHints: 0, reportedGone: false, done: false,
});

/** Een missie buiten de jacht op een contact. De nieuwe horen bij de laag locaties. */
function sideMission(w: WorldState, game: Game, player: Player, ctx: Ctx): Mission | null {
  const options: Mission[] = [];
  const add = (type: MissionType, extra: Partial<Mission>) =>
    options.push({ ...newMission(game, player, type, ctx), ...extra });

  const secret = searchCard(w, game, player, ctx);
  if (secret && !player.knowsPlaces) add("search", { secretCode: secret.code });
  const places = traceable(w);
  const others = game.players.filter((p) => p.present && p.id !== player.id);
  if (places.length > 0 && others.length > 0) {
    add("word", { targetId: pick(others, ctx).id, word: pick(linesOf(w, "words"), ctx) });
    if (others.length >= 3) add("toast", { word: pick(linesOf(w, "heroes"), ctx), toasts: {} });
    if (places.length >= 3)
      add("regular", { places: shuffle(places, ctx).slice(0, 3).map((c) => c.code) });
    // Alleen iemand volgen die al ergens gezien is, anders is er geen antwoord
    const seen = others.filter((p) => lastSeen(w, game, p.id));
    if (seen.length > 0) add("shadow", { targetId: pick(seen, ctx).id });
  }
  if (options.length === 0 && secret) add("search", { secretCode: secret.code });

  const before = new Set(game.missions.filter((m) => m.playerId === player.id).map((m) => m.type));
  const fresh = options.filter((m) => !before.has(m.type));
  return options.length === 0 ? null : pick(fresh.length > 0 ? fresh : options, ctx);
}

/** Wie iets voor elkaar krijgt, verdient een fiche en een nieuwe aanwijzing */
export function reward(w: WorldState, game: Game, player: Player, ctx: Ctx): string {
  player.chips++;
  const note = giveFact(game, player, ctx);
  return [hasTraces(w) && "Je krijgt een fiche.", note && `Nieuw in je dossier: ${note}`].filter(Boolean).join(" ");
}

function finishMission(w: WorldState, game: Game, player: Player, m: Mission, ctx: Ctx): string {
  m.done = true;
  return `Missie gelukt. ${reward(w, game, player, ctx)}`.trim();
}

/** Vooruitlopen mag: wat je al vond, telt mee zodra de missie komt */
function alreadyDone(game: Game, player: Player, m: Mission): boolean {
  if (m.contactId) return player.met.includes(m.contactId);
  if (m.secretCode) return player.secretsSeen.includes(m.secretCode);
  return m.type === "regular" && m.places!.every((c) => inList(game, player.id, c));
}

function addMission(w: WorldState, game: Game, player: Player, m: Mission, ctx: Ctx) {
  m.from ??= textOf(w, "sender");
  game.missions.push(m);
  if (!alreadyDone(game, player, m)) return;
  m.known = true;
  addLog(player, `${textOf(w, "known")} ${finishMission(w, game, player, m, ctx)}`, ctx);
}

function setContact(game: Game, m: Mission, contact: Player, ctx: Ctx) {
  // Met zijn tweeën valt er niet te raden wie het is. De codenaam achterhalen blijft wel een klus.
  if (m.type === "contact" && presentCount(game) < 3) m.type = "intercept";
  m.contactId = contact.id;
  m.candidates = m.type === "contact" ? candidatesFor(game, m.playerId, contact, ctx) : [];
}

const openMissions = (game: Game, playerId: string) =>
  game.missions.filter((m) => m.playerId === playerId && isOpen(m));

function openMission(game: Game, player: Player, id: string): Mission {
  const m = openMissions(game, player.id).find((x) => x.id === id);
  if (!m) throw new GameError("Deze missie is al klaar.");
  return m;
}

/** Verdeelt pas een missie als de speler kijkt, zodat niemand op een afwezige wacht. Oude missies blijven staan. */
export function ensureMission(w: WorldState, game: Game, player: Player, ctx: Ctx) {
  if (game.wave === 0 || !player.present || game.missions.some((m) => m.wave === game.wave && m.playerId === player.id)) return;

  const here = eligibleContacts(w, game, [player.id]).filter((p) => !huntedBefore(game, player.id, p.id));
  const active = game.missions.filter((m) => m.wave === game.wave && m.contactId && !m.dropped);
  const isFree = (p: Player) => !active.some((m) => m.contactId === p.id);

  // 1. Een contact waar nog maar één kant van de puzzel op zit
  const halfOpen = here.flatMap((p): { p: Player; type: "contact" | "intercept" }[] => {
    if (game.deliveries[key(game.wave, p.id)]) return [];
    const types = active.filter((m) => m.contactId === p.id).map((m) => m.type);
    if (types.length === 0) return [];
    if (!types.includes("contact")) return [{ p, type: "contact" }];
    if (!types.includes("intercept") && canBreakIn(w)) return [{ p, type: "intercept" }];
    return [];
  });
  // 2. Een nieuw contact, tot elk contact twee jagers kan hebben. Met locaties blijft er ruimte voor andere missies.
  const contacts = new Set(active.map((m) => m.contactId)).size;
  const present = presentCount(game);
  const maxContacts = hasTraces(w) ? Math.max(1, Math.floor(present * 0.4)) : Math.floor(present / 2);
  const fresh = here.filter(isFree);
  // 3. Anders zoeken, en als dat niet kan toch een contact
  const side = sideMission(w, game, player, ctx);

  let mission: Mission;
  if (halfOpen.length > 0) {
    const slot = pick(halfOpen, ctx);
    mission = newMission(game, player, slot.type, ctx);
    setContact(game, mission, slot.p, ctx);
  } else if (fresh.length > 0 && contacts < maxContacts) {
    mission = newMission(game, player, huntType(w, ctx), ctx);
    setContact(game, mission, bestContact(game, fresh, ctx), ctx);
  } else if (side && (side.type !== "search" || !player.knowsPlaces || here.length === 0)) {
    mission = side;
  } else if (here.length > 0) {
    mission = newMission(game, player, huntType(w, ctx), ctx);
    setContact(game, mission, bestContact(game, here, ctx), ctx);
  } else {
    return; // Nog niets te doen; volgende keer opnieuw proberen
  }
  addMission(w, game, player, mission, ctx);
}

function moveMission(w: WorldState, game: Game, m: Mission, next: Player | null, ctx: Ctx) {
  const hunter = byId(game, m.playerId);
  const old = m.contactId!;
  let contact = next;
  if (!contact) {
    const options = eligibleContacts(w, game, [hunter.id, old]).filter((p) => !huntedBefore(game, hunter.id, p.id));
    contact = options.length > 0 ? bestContact(game, options, ctx) : null;
  }
  m.assignedAt = ctx.now;
  m.bonusHints = 0;
  if (contact) return setContact(game, m, contact, ctx);
  const side = sideMission(w, game, hunter, ctx);
  if (side) {
    Object.assign(m, side, { id: m.id, reportedGone: m.reportedGone });
  } else {
    // Niets mogelijk: haal de missie weg, dan komt er een nieuwe zodra het kan
    game.missions.splice(game.missions.indexOf(m), 1);
  }
}

export function reportGone(w: WorldState, player: Player, id: string, ctx: Ctx): string {
  const game = needGame(w);
  const m = openMission(game, player, id);
  if (m.reportedGone) throw new GameError("Dit kan maar één keer per missie.");
  if (!m.contactId) {
    const other = sideMission(w, game, player, ctx);
    if (!other || other.type === m.type) throw new GameError("Er is nu geen andere missie.");
    game.missions.splice(game.missions.indexOf(m), 1);
    addMission(w, game, player, { ...other, wave: m.wave, reportedGone: true }, ctx);
    return "Je hebt een andere missie.";
  }
  const others = eligibleContacts(w, game, [player.id]).filter((p) => !huntedBefore(game, player.id, p.id));
  if (others.length === 0 && !sideMission(w, game, player, ctx)) throw new GameError("Er is nu niemand anders om op te jagen.");
  m.reportedGone = true;
  moveMission(w, game, m, null, ctx);
  return "Je missie is aangepast.";
}

/** Weg ermee, zonder straf. Een nieuwe komt gewoon bij de volgende missieping. */
export function dropMission(w: WorldState, player: Player, id: string): string {
  openMission(needGame(w), player, id).dropped = true;
  return "Weggegooid. Je vindt de missie terug in het menu.";
}

/** Toch doen. Kan alleen als de mensen en plekken uit de missie er nog zijn. */
export function resumeMission(w: WorldState, player: Player, id: string, ctx: Ctx): string {
  const game = needGame(w);
  const m = game.missions.find((x) => x.id === id && x.playerId === player.id && x.dropped && !x.done);
  if (!m) throw new GameError("Deze missie ligt niet meer in de prullenbak.");
  if (!player.present) throw new GameError("Je bent afgemeld. Doe eerst weer mee.");
  const open = new Set(traceable(w).map((c) => c.code));
  const possible = alreadyDone(game, player, m)
    || (m.contactId ? eligibleContacts(w, game, [player.id]).some((p) => p.id === m.contactId) && (m.type !== "intercept" || canBreakIn(w))
      : m.secretCode ? w.cards.some((c) => c.code === m.secretCode)
        : (!m.targetId || byId(game, m.targetId).present) && (m.places ?? []).every((c) => open.has(c)));
  if (!possible) throw new GameError("Deze missie kan nu niet meer. Er is iemand vertrokken of een plek gesloten.");
  delete m.dropped;
  if (!alreadyDone(game, player, m)) return "De missie staat weer bij je open.";
  m.known = true;
  return `${textOf(w, "known")} ${finishMission(w, game, player, m, ctx)}`;
}

/** Een missie heeft geen eindtijd, dus de status volgt uit wat er al gebeurd is */
const statusOf = (m: Mission, ctx: Ctx): MissionStatus =>
  m.dropped ? "dropped" : m.claimed || (m.blockedUntil ?? 0) > ctx.now ? "waiting" : ctx.now - m.assignedAt < NEW_FOR ? "new" : "busy";

const hintLevel = (game: Game, m: Mission, ctx: Ctx) =>
  m.bonusHints + (ctx.now >= m.assignedAt + game.hintMinutes * MINUTE ? 1 : 0);

// ---------- kaarten scannen ----------

export function answerPass(w: WorldState, player: Player, code: string, spoken: string, ctx: Ctx): string {
  const game = needGame(w);
  const ownerId = game.owners[code];
  if (cardOf(w, code).kind !== "pass" || !ownerId) throw new GameError("Deze pas is nog van niemand.");
  if (ownerId === player.id) throw new GameError("Dit is je eigen pas.");
  const owner = byId(game, ownerId);

  const tries = player.passTries[ownerId] ?? { count: 0, until: 0 };
  if (tries.until > ctx.now) throw new GameError("Te vaak fout. Probeer het over een paar minuten opnieuw.");
  if (normalize(spoken) !== normalize(owner.codename)) {
    tries.count++;
    if (tries.count >= PASS_TRIES) Object.assign(tries, { count: 0, until: ctx.now + PASS_BLOCK });
    player.passTries[ownerId] = tries;
    return "Die codenaam klopt niet.";
  }
  delete player.passTries[ownerId];

  const m = openMissions(game, player.id).find((x) => x.contactId === ownerId);
  const known = player.met.includes(ownerId);
  if (known && !m) return "Jullie kennen elkaar al.";
  if (!known) {
    player.met.push(ownerId);
    owner.chips++;
    addLog(owner, `${player.name} kende je codenaam en kreeg je informatie.${hasTraces(w) ? " Jij krijgt een fiche." : ""}`, ctx);
  }
  if (!m) {
    const note = giveFact(game, player, ctx);
    return `De codenaam klopt.${note ? ` Nieuw in je dossier: ${note}` : " Meer weet je contact ook niet."}`;
  }
  const deliveryKey = key(m.wave, ownerId);
  const winner = game.deliveries[deliveryKey];
  if (winner) {
    m.done = true;
    m.beatenBy = byId(game, winner).codename;
    return `Je krijgt een lege envelop. Er staat alleen op: “${withName(textOf(w, "envelope"), m.beatenBy)}”`;
  }
  game.deliveries[deliveryKey] = player.id;
  return finishMission(w, game, player, m, ctx);
}

function lockerQuestion(game: Game, player: Player, owner: Player, ctx: Ctx) {
  // Bewaard tot het antwoord valt, anders verraadt opnieuw openen welk antwoord steeds terugkomt
  return game.vaultQuestions[key(player.id, owner.id)] ??= (() => {
    const fact = pick(FACT_KEYS, ctx);
    const right = owner.cover[fact];
    const inPlay = new Set(game.players.map((p) => p.cover[fact]));
    const wrong = shuffle(FACTS[fact].options.filter((v) => v !== right), ctx);
    wrong.sort((a, b) => Number(inPlay.has(b)) - Number(inPlay.has(a)));
    return { fact, options: shuffle([right, ...wrong.slice(0, 3)], ctx) };
  })();
}

function needLockers(w: WorldState, code: string): Card {
  const card = cardOf(w, code);
  if (card.action !== "lockers") throw new GameError("Hier zijn geen kluisjes.");
  if (!card.enabled) throw new GameError("Deze locatie is dicht.");
  return card;
}

/** Inbreken in het kluisje van een ander. Een kluisje is van de speler, dus het hangt niet af van welk kaartje je scant. */
export function crackLocker(
  w: WorldState, player: Player, code: string, ownerId: string, attempt: { answer: string } | "picklock", ctx: Ctx,
): string {
  const game = needGame(w);
  needLockers(w, code);
  if (ownerId === player.id) throw new GameError("Dit is je eigen kluisje.");
  const owner = byId(game, ownerId);
  if (player.cracked.includes(ownerId)) return "Dit kluisje had je al open.";

  if (attempt === "picklock") {
    if (player.picklocks < 1) throw new GameError("Je hebt geen loper.");
    player.picklocks--;
  } else {
    if ((player.vaultBlocks[ownerId] ?? 0) > ctx.now) throw new GameError("Dit kluisje blijft nog even dicht voor jou.");
    const { fact, options } = lockerQuestion(game, player, owner, ctx);
    if (!options.includes(attempt.answer)) throw new GameError("Kies een van de antwoorden.");
    if (attempt.answer !== owner.cover[fact]) {
      player.vaultBlocks[ownerId] = ctx.now + LOCKER_BLOCK;
      delete game.vaultQuestions[key(player.id, ownerId)];
      addLog(owner, `Alarm! ${player.name} probeerde in te breken in je kluisje.`, ctx);
      return "Fout! Dit kluisje blijft 15 minuten dicht voor jou, en de eigenaar weet dat jij het was.";
    }
  }
  player.cracked.push(ownerId);
  addLog(owner, "Er is ingebroken in je kluisje. Iemand kent nu je codenaam.", ctx);
  return "Gekraakt!";
}

/** Extra hint bij een missie op een contact; false als er niets meer te hinten valt */
function giveHint(game: Game, player: Player, ctx: Ctx): boolean {
  const m = openMissions(game, player.id).findLast((m) => m.contactId && hintLevel(game, m, ctx) < 2);
  if (!m) return false;
  m.bonusHints++;
  return true;
}

/** Een feit over een ander, liefst een dat de speler nog niet heeft; null als er niets te vertellen valt */
function giveFact(game: Game, player: Player, ctx: Ctx): string | null {
  const all = game.players.filter((p) => p.id !== player.id && p.present).flatMap((p) =>
    FACT_KEYS.map((f) => `${p.name}: ${FACTS[f].label.toLowerCase()} is ${p.cover[f]}.`));
  const fresh = all.filter((note) => !player.notes.includes(note));
  if (fresh.length === 0) return null;
  const note = pick(fresh, ctx);
  player.notes.unshift(note);
  return note;
}

/** Geeft tekst over de vondst; doet per speler maar één keer iets. */
function openSecret(w: WorldState, game: Game, player: Player, card: Card, ctx: Ctx): { text: string; first: boolean } {
  const parts: string[] = [];
  const m = openMissions(game, player.id).find((m) => m.secretCode === card.code);
  if (m) parts.push(finishMission(w, game, player, m, ctx));
  const first = !player.secretsSeen.includes(card.code);
  if (first) {
    player.secretsSeen.push(card.code);
    addLog(player, `Je vond geheime kaart ${card.number}.`, ctx);
    if (card.story) player.notes.unshift(card.story);
    if (card.content === "picklock") {
      player.picklocks++;
      parts.push("Je vindt een loper. Daarmee open je één kluisje zonder de vraag te beantwoorden.");
    } else if (card.content === "none") {
      if (!card.story) parts.push("Er staat niets op. Of het is weggegumd.");
    } else if (giveHint(game, player, ctx)) {
      parts.push("Je vindt een extra hint. Hij staat bij je missie.");
    } else {
      const note = giveFact(game, player, ctx);
      parts.push(note ? `Je vindt een geheim dossier. ${note}` : "Het dossier is leeg.");
    }
    parts.push("Leg de kaart terug op zijn plek.");
  }
  if (parts.length === 0) parts.push("Deze kaart had je al gevonden.");
  return { text: parts.join(" "), first };
}

/** Wat ziet deze speler als hij dit kaartje scant? */
export function scan(w: WorldState, player: Player, code: string, ctx: Ctx): CardView {
  const game = needGame(w);
  const card = cardOf(w, code);
  if (card.kind === "game") return { kind: "game" };
  if (card.kind === "door") return { kind: "door", present: player.present };
  if (card.kind === "secret") {
    ensureMission(w, game, player, ctx);
    const { text, first } = openSecret(w, game, player, card, ctx);
    return { kind: "secret", story: card.story ?? null, found: [...arrive(w, game, player, code, ctx), text].join(" "), first };
  }

  if (card.kind === "place") {
    ensureMission(w, game, player, ctx);
    return placeView(w, game, player, card, ctx, card.enabled
      ? [...arrive(w, game, player, code, ctx), ...(hasTraces(w) && card.action !== "guestbook" ? visit(w, game, player, code, ctx, card.action) : [])] : []);
  }

  const ownerId = game.owners[code];
  if (!ownerId) return { kind: "unclaimed", number: card.number, alreadyHasOne: owns(w, game, player.id, "pass") };
  if (ownerId === player.id) return { kind: "ownPass" };
  const owner = byId(game, ownerId);
  return {
    kind: "pass", owner: owner.name, met: player.met.includes(ownerId), blockedUntil: future(player.passTries[ownerId]?.until, ctx),
    toast: openMissions(game, player.id).find((m) => m.type === "toast")?.word ?? null,
  };
}

/** Proost: drie verschillende passen binnen twee minuten */
export function toastWith(w: WorldState, player: Player, code: string, ctx: Ctx): { card: CardView; message: string | null } {
  const game = needGame(w);
  const ownerId = game.owners[code];
  if (!ownerId || ownerId === player.id) throw new GameError("Scan de pas van een ander.");
  const m = openMissions(game, player.id).find((m) => m.type === "toast");
  if (!m) throw new GameError("Je hoeft nu niet te proosten.");
  m.toasts![ownerId] = ctx.now;
  const count = Object.values(m.toasts!).filter((at) => ctx.now - at < TOAST_WINDOW).length;
  return {
    message: count >= TOAST_SIZE ? finishMission(w, game, player, m, ctx) : null,
    card: { kind: "toast", owner: byId(game, ownerId).name, left: Math.max(0, TOAST_SIZE - count) },
  };
}

const future = (t: number | undefined, ctx: Ctx) => (t && t > ctx.now ? t : null);

/** Wat ziet deze speler als hij het kluisje van een ander kiest? */
export function openLocker(w: WorldState, player: Player, code: string, ownerId: string, ctx: Ctx): CardView {
  const game = needGame(w);
  needLockers(w, code);
  if (ownerId === player.id) throw new GameError("Dit is je eigen kluisje.");
  const owner = byId(game, ownerId);
  const cracked = player.cracked.includes(ownerId);
  const q = lockerQuestion(game, player, owner, ctx);
  return {
    kind: "locker", id: owner.id, owner: owner.name,
    blockedUntil: future(player.vaultBlocks[ownerId], ctx),
    codename: cracked ? owner.codename : null,
    question: FACTS[q.fact].question(owner.name),
    options: q.options,
    canPick: player.picklocks > 0,
  };
}

// ---------- locaties ----------

/** Locaties die meespelen. Het gastenboek is alleen voor de leuk, dus daar komt geen missie, spoor of fiche. */
export const openPlaces = (w: WorldState) => w.cards.filter((c) => c.kind === "place" && c.enabled && c.action !== "guestbook");
/** Doen alleen de kluisjes mee, dan speel je zonder fiches en sporen */
const hasTraces = (w: WorldState) => openPlaces(w).some((c) => c.action !== "lockers");
const openLockers = (w: WorldState) => openPlaces(w).filter((c) => c.action === "lockers");
const canBreakIn = (w: WorldState) => openLockers(w).length > 0;
/** Alles met een bezoekerslijst */
const traceable = (w: WorldState): { code: string; name: string }[] =>
  hasTraces(w) ? openPlaces(w).map((c) => ({ code: c.code, name: c.name! })) : [];
const placeName = (w: WorldState, code: string) => traceable(w).find((c) => c.code === code)?.name ?? "een gesloten locatie";
/** In een kleine groep korter, anders duwt niemand je ooit uit een lijst */
const listSize = (game: Game) =>
  presentCount(game) >= LARGE_GROUP ? 5 : Math.min(3, Math.max(1, presentCount(game) - 1));

/** Bezoeken die een ander kan zien, nieuwste eerst */
const tracesAt = (game: Game, code: string) =>
  game.visits.filter((v) => v.code === code && v.trace !== "wiped").sort((a, b) => b.at - a.at);

const traceName = (game: Game, v: Visit) => v.alias ?? byId(game, v.playerId).codename;

const visitorsAt = (game: Game, viewer: Player, code: string) =>
  tracesAt(game, code).filter((v) => v.playerId !== viewer.id).slice(0, listSize(game))
    .map((v) => ({ at: v.at, name: traceName(game, v) }));

const inList = (game: Game, playerId: string, code: string) =>
  tracesAt(game, code).slice(0, listSize(game)).some((v) => v.playerId === playerId);

/** Laatste locatie waar iemand onder de eigen codenaam in de lijst kwam */
function lastSeen(w: WorldState, game: Game, playerId: string): string | null {
  const open = new Set(traceable(w).map((c) => c.code));
  return game.visits
    .filter((v) => v.playerId === playerId && v.trace === "visible" && open.has(v.code))
    .sort((a, b) => b.at - a.at)[0]?.code ?? null;
}

const visitOf = (game: Game, playerId: string, code: string) =>
  game.visits.find((v) => v.code === code && v.playerId === playerId);

/** Legt het bezoek vast. Geeft meldingen terug over wat daardoor gebeurde. */
function visit(w: WorldState, game: Game, player: Player, code: string, ctx: Ctx, action?: PlaceAction): string[] {
  const notices: string[] = [];
  let own = visitOf(game, player.id, code);
  if (!own) {
    own = { code, playerId: player.id, at: ctx.now, trace: "visible" };
    game.visits.push(own);
  }
  own.at = ctx.now;
  // Opnieuw openen mag een net gewist of vermomd spoor niet terugzetten
  if (own.trace === "visible" || ctx.now - (own.hiddenAt ?? 0) >= HIDDEN_FOR) {
    own.trace = "visible";
    delete own.alias;
    if (player.disguises > 0 && action !== "stock") {
      player.disguises--;
      Object.assign(own, { trace: "disguised", alias: newCodename(game, ctx), hiddenAt: ctx.now });
      notices.push(`Je vermomming werkt. Anderen zien hier ${own.alias}.`);
    }
  }

  if (action === "meeting") {
    for (const v of game.visits) {
      if (v.code !== code || v.playerId === player.id || ctx.now - v.at >= MEET_WINDOW) continue;
      const pair = [player.id, v.playerId].sort().join(":");
      if (game.meets.includes(pair)) continue;
      game.meets.push(pair);
      const other = byId(game, v.playerId);
      player.chips++;
      other.chips++;
      addLog(other, "Je ontmoeting is gelukt. Je krijgt een fiche.", ctx);
      notices.push("Je ontmoeting is gelukt. Jullie krijgen allebei een fiche.");
    }
  }

  for (const m of openMissions(game, player.id))
    if (m.type === "regular" && m.places!.every((c) => inList(game, player.id, c)))
      notices.push(`Iedereen kent je hier. ${finishMission(w, game, player, m, ctx)}`);
  return notices;
}

function placeView(w: WorldState, game: Game, player: Player, card: Card, ctx: Ctx, notices: string[] = []): CardView {
  const action = card.action!;
  const def = PLACES[action];
  const letter = game.letters.filter((l) => l.code === card.code).at(-1);
  const elsewhere = traceable(w).filter((c) => c.code !== card.code);
  return {
    kind: "place", name: card.name!, action, text: card.story ?? def.text, notices,
    sentences: action === "mailbox" ? linesOf(w, "letters") : [],
    active: !!card.enabled,
    visitors: visitorsAt(game, player, card.code),
    trace: visitOf(game, player.id, card.code)?.trace ?? null,
    button: def.button, cost: def.cost,
    againAt: againAt(player, card, ctx),
    chipAt: action === "roulette" ? future(player.chipAt, ctx) : null,
    letter: action === "mailbox" && letter ? letter.text : null,
    people: action !== "mailbox" ? [] : game.players.filter((p) => p.present).map((p) => ({ id: p.id, name: p.name })),
    lockers: action !== "lockers" ? [] : game.players.filter((p) => p.present && p.id !== player.id)
      .map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    book: action === "guestbook" && card.enabled ? [...(w.book ?? [])].reverse() : [],
    elsewhere: action === "bar" ? elsewhere : [],
    busy: action !== "balcony" ? [] : elsewhere.map((c) => ({
      name: c.name,
      count: tracesAt(game, c.code).filter((v) => ctx.now - v.at < BUSY_WINDOW).length,
    })).sort((a, b) => b.count - a.count),
  };
}

/** Een berichtje in het gastenboek */
export function writeInBook(w: WorldState, player: Player, code: string, raw: string, ctx: Ctx): { card: CardView; message: string } {
  const game = needGame(w);
  const card = cardOf(w, code);
  if (card.action !== "guestbook" || !card.enabled) throw new GameError("Hier ligt geen gastenboek.");
  const text = raw.trim();
  if (text.length < 1 || text.length > 500) throw new GameError("Schrijf een berichtje van 1 tot 500 tekens.");
  const book = (w.book ??= []);
  if (book.length >= MAX_BOOK) throw new GameError("Het gastenboek is vol.");
  book.push({ at: ctx.now, name: player.name, text });
  return { card: placeView(w, game, player, card, ctx), message: "Je berichtje staat in het gastenboek." };
}

/** Vanaf wanneer de actie hier weer mag; null als het nu kan */
const againAt = (player: Player, card: Card, ctx: Ctx) => {
  const wait = card.kind === "place" ? PLACES[card.action!].wait : 0;
  return wait > 0 && player.used[card.code] !== undefined ? future(player.used[card.code]! + wait * MINUTE, ctx) : null;
};

export type PlaceMove =
  | { what: "use" }
  | { what: "wipe" }
  | { what: "collect" }
  | { what: "peek"; place: string }
  | { what: "bet"; color: "rood" | "zwart" }
  | { what: "letter"; sentence: string; about: string };

export function actAtPlace(w: WorldState, player: Player, code: string, move: PlaceMove, ctx: Ctx): { card: CardView; message: string } {
  const game = needGame(w);
  const card = cardOf(w, code);
  if (card.kind !== "place" || !card.enabled) throw new GameError("Deze locatie is dicht.");
  const own = visitOf(game, player.id, code);
  if (!own) throw new GameError("Scan de locatie eerst.");
  const done = (message: string) =>
    ({ card: placeView(w, game, player, card, ctx), message });
  const pay = (chips: number) => {
    if (player.chips < chips) throw new GameError(chips === 1 ? "Je hebt geen fiche." : `Je hebt niet genoeg fiches. Dit kost er ${chips}.`);
    player.chips -= chips;
  };

  if (move.what === "wipe") {
    if (own.trace === "wiped") throw new GameError("Je spoor is hier al weg.");
    pay(1);
    delete own.alias;
    Object.assign(own, { trace: "wiped", hiddenAt: ctx.now });
    return done("Je spoor is gewist. Je bent hier nooit geweest.");
  }
  const action = card.action!;
  const only = (wanted: PlaceAction) => {
    if (action !== wanted) throw new GameError("Dat kan hier niet.");
  };
  const checkUse = () => {
    if (againAt(player, card, ctx)) throw new GameError("Dat kan nog niet. Kom later terug.");
  };
  const countUse = () => { player.used[code] = ctx.now; };

  switch (move.what) {
    case "collect":
    case "bet": {
      only("roulette");
      if (player.chipAt > ctx.now) throw new GameError("De croupier kent je nog. Kom later terug.");
      if (move.what === "collect") {
        player.chips++;
        player.chipAt = ctx.now + CHIP_EVERY;
        return done("Je pakt een fiche.");
      }
      pay(1);
      player.chipAt = ctx.now + CHIP_EVERY;
      const color = ctx.rand() < 0.5 ? "rood" : "zwart";
      if (color !== move.color) return done(`Het is ${color}. Je fiche is weg.`);
      player.chips += 2;
      return done(`Het is ${color}! Je krijgt 2 fiches.`);
    }
    case "letter": {
      only("mailbox");
      checkUse();
      const sentence = linesOf(w, "letters").find((l) => l === move.sentence);
      if (!sentence) throw new GameError("Kies een zin.");
      const text = withName(sentence, byId(game, move.about).name);
      countUse();
      game.letters = [...game.letters.filter((l) => l.code !== code), { code, at: ctx.now, text }];
      return done("Je briefje ligt klaar voor de volgende.");
    }
    case "peek": {
      only("bar");
      const place = traceable(w).find((c) => c.code === move.place && c.code !== code);
      if (!place) throw new GameError("Kies een andere locatie.");
      pay(PLACES.bar.cost);
      const names = visitorsAt(game, player, place.code).map((v) => v.name);
      return done(names.length > 0 ? `${place.name}: ${names.join(", ")}.` : `${place.name}: daar is niemand gezien.`);
    }
    case "use":
      checkUse();
      switch (action) {
        case "bar": {
          if (player.chips < PLACES.bar.cost) throw new GameError("Je hebt geen fiche.");
          const note = giveHint(game, player, ctx) ? "De barman kent je missie. Er staat een extra hint bij." : giveFact(game, player, ctx);
          if (!note) throw new GameError("De barman weet niets nieuws. Je houdt je fiche.");
          pay(PLACES.bar.cost);
          return done(note);
        }
        case "lab":
          pay(PLACES.lab.cost);
          countUse();
          player.picklocks++;
          return done("Je loper is klaar. Voorzichtig, hij is nog warm.");
        case "stock":
          countUse();
          player.disguises++;
          return done("Je hebt een vermomming: een zonnebril met een snor eraan.");
        case "coats": {
          const note = giveFact(game, player, ctx);
          if (!note) throw new GameError("Je vindt alleen een oud bonnetje.");
          countUse();
          return done(note);
        }
        default: throw new GameError("Dat kan hier niet.");
      }
  }
}

/** Wachtwoord: de speler meldt dat het woord gevallen is; het doelwit bevestigt. */
export function claimWord(w: WorldState, player: Player, id: string): string {
  const game = needGame(w);
  const m = openMission(game, player, id);
  if (m.type !== "word") throw new GameError("Deze missie heeft geen wachtwoord.");
  m.claimed = true;
  return `${byId(game, m.targetId!).name} moet het nog bevestigen. Vraag even of diegene de spelpagina opent.`;
}

const wordsToConfirm = (game: Game, player: Player) =>
  game.missions.filter((m) => m.type === "word" && m.claimed && isOpen(m) && m.targetId === player.id);

export function confirmWord(w: WorldState, player: Player, id: string, yes: boolean, ctx: Ctx): string {
  const game = needGame(w);
  const m = wordsToConfirm(game, player).find((x) => x.id === id);
  if (!m) throw new GameError("Hier valt niets meer te bevestigen.");
  const hunter = byId(game, m.playerId);
  if (yes) {
    addLog(hunter, `${player.name} heeft het wachtwoord bevestigd. ${finishMission(w, game, hunter, m, ctx)}`, ctx);
    return `Betrapt! Dit was de missie van ${hunter.name}.`;
  }
  m.claimed = false;
  addLog(hunter, `${player.name} zegt dat het wachtwoord niet gevallen is.`, ctx);
  return "Goed opgelet. De missie gaat door.";
}

/** Schaduw: waar was je doelwit het laatst? */
export function answerShadow(w: WorldState, player: Player, id: string, code: string, ctx: Ctx): string {
  const game = needGame(w);
  const m = openMission(game, player, id);
  if (m.type !== "shadow") throw new GameError("Je volgt nu niemand.");
  if ((m.blockedUntil ?? 0) > ctx.now) throw new GameError("Wacht even voordat je weer antwoordt.");
  if (lastSeen(w, game, m.targetId!) !== code) {
    m.blockedUntil = ctx.now + SHADOW_BLOCK;
    return "Nee, daar was je doelwit niet het laatst. Over vijf minuten mag je weer antwoorden.";
  }
  addLog(byId(game, m.targetId!), "Je bent geschaduwd. Iemand wist precies waar je was.", ctx);
  return finishMission(w, game, player, m, ctx);
}

// ---------- weergaven ----------

function missionView(w: WorldState, game: Game, m: Mission, ctx: Ctx): MissionView {
  const view: MissionView = {
    id: m.id, type: m.type, status: statusOf(m, ctx), from: m.from ?? null, facts: [], hints: [],
    canReportGone: false, nextHintAt: null,
  };
  if (m.type !== "contact" && m.type !== "intercept") view.canReportGone = !m.reportedGone;
  if (m.type === "search") {
    view.place = w.cards.find((c) => c.code === m.secretCode)?.place ?? "Deze kaart is uit het spel gehaald.";
    return view;
  }
  if (m.type === "regular") {
    view.places = m.places!.map((code) => ({ code, name: placeName(w, code), ok: inList(game, m.playerId, code) }));
    return view;
  }
  if (m.type === "word") {
    view.contactName = byId(game, m.targetId!).name;
    view.word = m.word;
    view.claimed = !!m.claimed;
    return view;
  }
  if (m.type === "toast") {
    view.word = m.word;
    return view;
  }
  if (m.type === "shadow") {
    view.contactName = byId(game, m.targetId!).name;
    view.places = traceable(w).map((c) => ({ ...c, ok: false }));
    view.blockedUntil = future(m.blockedUntil, ctx);
    return view;
  }
  const contact = byId(game, m.contactId!);
  const { codename } = contact;
  const level = hintLevel(game, m, ctx);
  const hintAt = m.assignedAt + game.hintMinutes * MINUTE;
  view.canReportGone = !m.reportedGone;
  view.nextHintAt = future(hintAt, ctx);

  if (m.type === "contact") {
    view.codename = codename;
    view.facts.push(factView(contact, factFor(contact, 0)));
    if (level >= 1) view.facts.push(factView(contact, factFor(contact, 1)));
    let names = m.candidates;
    if (level >= 2) {
      const drop = names.find((id) => id !== contact.id);
      if (names.length > 2) names = names.filter((id) => id !== drop);
    }
    view.candidates = names.map((id) => byId(game, id).name);
  } else {
    view.contactName = contact.name;
    view.breakInAt = openLockers(w)[0]?.name;
    if (level >= 1) {
      const start = CODENAME_FIRST.find((f) => codename.startsWith(f)) ?? codename.slice(0, 3);
      view.hints.push(`De codenaam begint met “${start}”.`);
    }
    if (level >= 2) view.facts.push(factView(contact, lockerQuestion(game, byId(game, m.playerId), contact, ctx).fact));
  }
  return view;
}

const canReach = (game: Game, id: string) => Object.values(game.push).some((s) => s.playerId === id);

export function meView(w: WorldState, player: Player, ctx: Ctx): MeView {
  const game = needGame(w);
  ensureMission(w, game, player, ctx);
  const mine = game.missions.filter((m) => m.playerId === player.id).reverse();
  return {
    talk: game.talk,
    name: player.name, present: player.present, recovery: player.recovery, reachable: canReach(game, player.id),
    codename: player.codename,
    cover: FACT_KEYS.map((f) => factView(player, f)),
    hasPass: owns(w, game, player.id, "pass"),
    picklocks: player.picklocks,
    disguises: player.disguises,
    confirm: wordsToConfirm(game, player).map((m) => ({ id: m.id, name: byId(game, m.playerId).name, word: m.word! })),
    chips: hasTraces(w) ? player.chips : null,
    tasks: tasksOf(w, game, player, ctx),
    missions: mine.filter(isOpen).map((m) => missionView(w, game, m, ctx)),
    dropped: mine.filter((m) => !m.done && m.dropped).map((m) => missionView(w, game, m, ctx)),
    finished: mine.filter((m) => m.done).map((m) => ({
      type: m.type,
      note: m.known ? textOf(w, "known") : m.beatenBy ? `Een lege envelop. ${withName(textOf(w, "envelope"), m.beatenBy)}` : null,
    })),
    known: game.players
      .filter((p) => player.cracked.includes(p.id) || player.met.includes(p.id))
      .map((p) => ({ name: p.name, codename: p.codename })),
    pings: game.pings.filter((p) => p.sent && !p.hidden && (!p.to || p.to.includes(player.id))).sort((a, b) => b.at - a.at).slice(0, 5).map(({ id, at, text, from }) => ({ id, at, text, from: from ?? null })),
    notes: player.notes,
    log: player.log,
    guests: game.players.filter((p) => p.present).map((p) => p.name).sort((a, b) => a.localeCompare(b)),
  };
}

// ---------- beheer ----------

const nextNumber = (w: WorldState, kind: CardKind) =>
  Math.max(0, ...w.cards.filter((c) => c.kind === kind).map((c) => c.number)) + 1;

function nextLockersName(w: WorldState): string {
  const { name } = PLACES.lockers;
  for (let n = 1; ; n++) {
    const next = n === 1 ? name : `${name} ${n}`;
    if (!w.cards.some((c) => c.name === next)) return next;
  }
}

function addCard(w: WorldState, kind: CardKind, ctx: Ctx) {
  if (w.cards.length >= MAX_CARDS) throw new GameError(`Er zijn al ${MAX_CARDS} kaartjes.`);
  const number = nextNumber(w, kind);
  w.cards.push({
    code: randomCode(12, ctx), kind, number, written: false, place: "",
    content: kind === "secret" && number % 2 === 0 ? "picklock" : "hint",
  });
}

const inOpenMission = (w: WorldState, code: string) => !!w.game
  && (w.game.missions.some((m) => isOpen(m) && (m.secretCode === code || m.places?.includes(code)))
    || w.game.runs.some((r) => isRunning(r) && r.steps.some((s) => s.place === code))
    || lastLockersNeeded(w, w.game, code));

/** Een codenaam achterhalen kan alleen zolang er ergens kluisjes zijn */
const lastLockersNeeded = (w: WorldState, game: Game, code: string) => {
  const open = openLockers(w);
  return open.length === 1 && open[0]!.code === code && game.missions.some((m) => isOpen(m) && m.type === "intercept");
};

function checkPlace(rawName: string, action: string): { name: string; action: PlaceAction } {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 30) throw new GameError("Geef de locatie een naam van 1 tot 30 tekens.");
  const known = PLACE_ACTIONS.find((a) => a === action);
  if (!known) throw new GameError("Kies wat je op de locatie kunt doen.");
  return { name, action: known };
}

const cleanStory = (story: string) => story.trim().slice(0, 500) || undefined;

export const admin = {
  /** Leeg of gelijk aan de beginwaarde betekent: gebruik de beginwaarde */
  setTexts(w: WorldState, input: Record<string, unknown>) {
    const next = { ...w.texts };
    for (const key of TEXT_KEYS) {
      const raw = input[key];
      if (raw === undefined) continue;
      if (typeof raw !== "string" || raw.length > 4000) throw new GameError(`De tekst bij “${TEXTS[key].label}” is te lang.`);
      const rows = raw.split("\n").map((l) => l.trim()).filter(Boolean);
      const text = "lines" in TEXTS[key] ? rows.join("\n") : rows.join(" ");
      if (key === "sender" && text.length > 40) throw new GameError("De afzender mag hooguit 40 tekens zijn.");
      if ((key === "mission" || key === "hint") && text.length > 300) throw new GameError("Een melding mag hooguit 300 tekens zijn.");
      if (text === "" || text === TEXTS[key].value) delete next[key];
      else next[key] = text;
    }
    w.texts = next;
  },
  /** Vult aan wat er nog ontbreekt; bestaande kaartjes blijven geldig. Het aantal gasten hoeft niemand te weten. */
  createSet(w: WorldState, ctx: Ctx) {
    const count = (kind: CardKind) => w.cards.filter((c) => c.kind === kind).length;
    const passes = count("pass") > 0 ? 0 : FIRST_PASSES;
    for (const kind of ["game", "door"] as const) if (count(kind) === 0) addCard(w, kind, ctx);
    for (let i = 0; i < passes; i++) addCard(w, "pass", ctx);
    while (count("secret") < 2) addCard(w, "secret", ctx);
    if (!w.cards.some((c) => c.action === "lockers")) admin.addPlace(w, PLACES.lockers.name, "lockers", ctx);
  },
  addCards(w: WorldState, kind: CardKind, count: number, ctx: Ctx) {
    if (!Number.isInteger(count) || count < 1 || count > MAX_PLAYERS) throw new GameError(`Maak 1 tot ${MAX_PLAYERS} kaartjes per keer.`);
    if (w.cards.length + count > MAX_CARDS) throw new GameError(`Er passen hooguit ${MAX_CARDS} kaartjes in het spel.`);
    for (let i = 0; i < count; i++) addCard(w, kind, ctx);
  },
  /** Zonder tijdstip gaat het bericht meteen weg */
  addPing(w: WorldState, order: { kind: PingKind; text: string; at: number | null; repeat: Ping["repeat"] }, ctx: Ctx) {
    const game = needGame(w);
    const { kind, at, repeat } = order;
    const text = kind === "text" ? order.text.trim() : textOf(w, kind);
    if (text.length < 1 || text.length > 300) throw new GameError("Schrijf een bericht van 1 tot 300 tekens.");
    if (at !== null && !(at > ctx.now && at < ctx.now + 365 * 24 * 60 * MINUTE)) throw new GameError("Kies een tijdstip in de toekomst.");
    const whole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
    if (repeat && !(whole(repeat.minutes, 5, 1440) && whole(repeat.left, 1, 20)))
      throw new GameError("Herhalen kan 1 tot 20 keer, met minstens 5 minuten ertussen.");
    if (game.pings.filter((p) => !p.sent).length >= MAX_PINGS) throw new GameError(`Er staan al ${MAX_PINGS} berichten klaar.`);
    game.pings.push({ id: randomCode(8, ctx), kind, at: at ?? ctx.now, text, repeat, sent: false, queue: [], reached: 0, failed: 0 });
    const done = game.pings.filter((p) => !p.to && p.sent && p.queue.length === 0);
    if (done.length > MAX_PINGS) game.pings.splice(game.pings.indexOf(done[0]!), 1);
    releasePings(w, ctx);
  },
  deletePing(w: WorldState, id: string) {
    const game = needGame(w);
    const ping = game.pings.find((p) => p.id === id);
    if (!ping || ping.sent) throw new GameError("Dit bericht is al verstuurd.");
    game.pings.splice(game.pings.indexOf(ping), 1);
  },
  /** Zet klaar welke soorten locaties nog ontbreken */
  addPlaces(w: WorldState, ctx: Ctx) {
    for (const action of PLACE_ACTIONS)
      if (!w.cards.some((c) => c.kind === "place" && c.action === action)) admin.addPlace(w, PLACES[action].name, action, ctx);
  },
  addPlace(w: WorldState, name: string, action: string, ctx: Ctx) {
    const checked = checkPlace(name, action);
    addCard(w, "place", ctx);
    Object.assign(w.cards.at(-1)!, checked, { enabled: true });
  },
  setPlace(w: WorldState, code: string, name: string, action: string, enabled: boolean, story: string) {
    const card = cardOf(w, code);
    if (card.kind !== "place") throw new GameError("Dit is geen locatie.");
    if ((!enabled || (card.action === "lockers" && action !== "lockers")) && inOpenMission(w, code)) throw new GameError("Iemand heeft deze locatie nu nodig voor een missie. Probeer het later.");
    Object.assign(card, checkPlace(name, action), { enabled, story: cleanStory(story) });
  },
  deleteCard(w: WorldState, code: string) {
    const card = cardOf(w, code);
    const inUse = (card.kind === "pass" && w.game?.owners[code]) || inOpenMission(w, code);
    if (inUse) throw new GameError("Dit kaartje is in gebruik in het huidige spel.");
    w.cards.splice(w.cards.indexOf(card), 1);
  },
  setWritten(w: WorldState, code: string, written: boolean) {
    cardOf(w, code).written = written;
  },
  setSecret(w: WorldState, code: string, place: string, content: string, story: string) {
    const card = cardOf(w, code);
    if (card.kind !== "secret") throw new GameError("Dit is geen geheime kaart.");
    if (content !== "hint" && content !== "picklock" && content !== "none") throw new GameError("Onbekende inhoud.");
    card.place = place.trim().slice(0, 120);
    card.content = content;
    card.story = cleanStory(story);
  },
  newGame(w: WorldState, hintMinutes: number, ctx: Ctx) {
    const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= 240;
    if (!ok(hintMinutes)) throw new GameError("Vul hele minuten in, van 1 tot 240.");
    w.game = {
      id: randomCode(8, ctx), hintMinutes, wave: 0, talk: false,
      players: [], missions: [], deliveries: {}, vaultQuestions: {}, owners: {}, visits: [], letters: [], meets: [], runs: [],
      // Wat je voor vanavond hebt klaargezet, blijft staan
      pings: w.game?.pings.filter((p) => !p.sent) ?? [], push: {},
    };
  },
  /** Napraten: iedereen mag zijn dossier laten zien. Wat nog klaarstond, komt niet meer. */
  setTalk(w: WorldState, talk: boolean) {
    const game = needGame(w);
    game.talk = talk;
    if (talk) for (const r of game.runs) stopRun(w, r.id);
    if (talk) game.pings = game.pings.filter((p) => p.sent);
  },
  setPresent(w: WorldState, id: string, present: boolean, ctx: Ctx) {
    setPresent(w, byId(needGame(w), id), present, ctx);
  },
  /** Meldt een speler af en maakt de pas vrij voor een ander */
  releaseCards(w: WorldState, id: string, ctx: Ctx) {
    goHome(w, byId(needGame(w), id), ctx);
  },
  /** Vier testspelers met een pas, zodat één telefoon genoeg is om alles te proberen */
  addTesters(w: WorldState, count: number, ctx: Ctx) {
    needGame(w);
    if (!Number.isInteger(count) || count < 1 || count > TESTERS.length)
      throw new GameError(`Kies 1 tot ${TESTERS.length} testspelers.`);
    const gameCard = w.cards.find((c) => c.kind === "game");
    if (!gameCard) throw new GameError("Maak eerst een set kaartjes.");
    for (const name of TESTERS.slice(0, count)) {
      const existing = w.game!.players.find((p) => p.name === name);
      if (existing && !existing.test) throw new GameError(`Er doet al een gewone speler mee die ${name} heet.`);
      const player = existing ?? join(w, gameCard.code, name, ctx);
      player.test = true;
      const free = w.cards.find((c) => c.kind === "pass" && !w.game!.owners[c.code]);
      if (free && !owns(w, w.game!, player.id, "pass")) claimCard(w, player, free.code);
    }
  },
  saveEvent, deleteEvent, startEvent, stopRun,
  addEventExamples: addExamples,
  setKnowsPlaces(w: WorldState, id: string, value: boolean) {
    byId(needGame(w), id).knowsPlaces = value;
  },
  /** Bewust zonder codenamen en missies, zodat de beheerder zelf kan meespelen */
  view(w: WorldState, ctx: Ctx): AdminView {
    const g = w.game;
    return {
      now: ctx.now,
      texts: Object.fromEntries(TEXT_KEYS.map((k) => [k, textOf(w, k)])) as Record<TextKey, string>,
      ...eventsView(w),
      testers: g?.players.filter((p) => p.test).map((p) => ({ name: p.name, token: p.token })) ?? [],
      cards: w.cards.map((c) => ({
        // Kluiskaarten uit een eerdere versie konden een eigenaar hebben; die telt niet meer
        ...c, owner: c.kind === "pass" && g?.owners[c.code] ? byId(g, g.owners[c.code]!).name : null,
      })),
      game: g && {
        talk: g.talk, wave: g.wave, hintMinutes: g.hintMinutes,
        pings: g.pings.filter((p) => !p.to).map(({ queue, ...p }) => ({ ...p, waiting: queue.length })).sort((a, b) => a.at - b.at),
        players: g.players.map((p) => ({
          id: p.id, name: p.name, present: p.present, recovery: p.recovery,
          reachable: canReach(g, p.id),
          hasPass: owns(w, g, p.id, "pass"), knowsPlaces: p.knowsPlaces,
        })),
      },
    };
  },
};
