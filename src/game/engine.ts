// Alle spelregels. Geen netwerk, opslag of klok: tijd en toeval komen binnen via Ctx,
// zodat elke regel te testen is.
import {
  CODENAME_FIRST, CODENAME_LAST, FACT_KEYS, FACTS, MINUTE, can, CONDS, OFFER_GETS, OFFERS, TEXT_KEYS, TEXTS, type Cond, type CondKind, type FactKey, type Offer, type OfferGet, type TextKey,
} from "./content";
import {
  addStarters, arrive, cardBusy, closeAt, forgetSpot, freePlaces, freeStarts, itemOf, joinTeam, keepSpot, linesAdmin, linesView, newSpot, nextLineTime, questsOf, stopRuns, takeLine, tick, type Item, type Line, type Run, type Spot,
} from "./lines";
import { allHold, condProblem, endDot, FIXED, handOver, startsAt, type FixedId, type GameEvent, type Story, type Team } from "./starts";
import { EXAMPLES } from "./starters";
import type { AdminView, CardView, MeView } from "./views";

export type CardKind = "game" | "pass" | "secret" | "place" | "door" | "prop";
export type SecretContent = "hint" | "picklock" | "item" | "none";

const LOCKER_BLOCK = 15 * MINUTE;
const PASS_BLOCK = 5 * MINUTE;
const PASS_TRIES = 3;
const MAX_PLAYERS = 60;
const MAX_DEVICES = 3;
const MAX_PINGS = 50;
const MAX_CARDS = 200;
const MAX_BOOK = 500;
/** Genoeg om met een klein groepje te beginnen; de rest komt erbij als er meer gasten zijn */
const FIRST_PASSES = 4;
const TESTERS = ["Test Anna", "Test Bram", "Test Chris", "Test Dewi"];
const START_CHIPS = 2;
const CHIP_EVERY = 15 * MINUTE;
const BUSY_WINDOW = 30 * MINUTE;
const MEET_WINDOW = 2 * MINUTE;
/** Zo lang blijft een gewist of vermomd spoor zo als je de pagina opnieuw opent */
const HIDDEN_FOR = 10 * MINUTE;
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
  /** Spullen die je bij een geheime kaart krijgt */
  item?: string;
  /** Bij een locatie of voorwerp */
  name?: string;
  enabled?: boolean;
  /** Wat je op een locatie kunt doen */
  offers?: Offer[];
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
  /** Laatste keer dat deze speler iets deed. Wie lang weg is, krijgt niets nieuws. */
  seenAt: number;
  /** Kreeg al een lijn bij binnenkomst */
  welcomed?: boolean;
  /** Lijnen die bij deze speler begonnen */
  began: string[];
  /** Lijnen die bij deze speler begonnen en nu klaar zijn */
  finished?: string[];
  /** Lijnen die beginnen zodra het kan */
  waiting?: string[];
  /** Bij welk team; leeg is geen */
  team?: string;
  /** Lijnen waar deze speler een rol in had */
  tookPart: string[];
  /** Spullen, ook onzichtbare */
  items: string[];
  /** Persoonlijke berichten, nieuwste eerst */
  letters: { at: number; text: string }[];
  cover: Record<FactKey, string>;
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
  /** "kaartcode:knop" -> wanneer je die daar het laatst gebruikte */
  used: Record<string, number>;
}

export interface Game {
  id: string;
  /** De dossiers zijn open: tijd om na te praten. Het spel zelf loopt door. */
  talk: boolean;
  players: Player[];
  /** Wanneer iedereen weer een nieuwe lijn krijgt; null is uit */
  nextRound: number | null;
  startedAt?: number;
  /** Gebeurtenissen die al gebeurd zijn, en wanneer */
  happened?: Record<string, number>;
  /** Gebeurtenissen die in Regie zijn teruggezet, en wanneer */
  undone?: Record<string, number>;
  /** Lijnen die al gespeeld zijn, en hoe vaak */
  played: Record<string, number>;
  /** "lijn@versie" -> de lijn zoals die was toen hij begon, zodat aanpassen een lopend spel niet breekt */
  scripts: Record<string, Line>;
  /** "inbreker:eigenaar" -> de vraag die nu openstaat */
  vaultQuestions: Record<string, { fact: FactKey; options: string[] }>;
  /** kaartcode -> spelerId */
  owners: Record<string, string>;
  visits: Visit[];
  /** "spelerId:spelerId" van ontmoetingen in de tuin */
  meets: string[];
  pings: Ping[];
  /** Gestarte lijnen, oudste eerst */
  runs: Run[];
  /** pushadres -> van wie en hoe te versleutelen; één telefoon heeft er één */
  push: Record<string, { playerId: string; p256dh: string; auth: string }>;
}

export type PingKind = "text" | "hint";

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
  /** Events uit 0.17 en eerder. Het spel gebruikt ze niet meer, maar gooit ze ook niet weg. */
  events?: unknown[];
  /** Opdrachtenlijnen, spullen en plekken; blijven staan bij een nieuw spel */
  lines?: Line[];
  items?: Item[];
  spots?: Spot[];
  teams?: Team[];
  stories?: Story[];
  happenings?: GameEvent[];
  /** Lijnen die beginnen bij binnenkomst, op vaste tijden of met een ID-kaart */
  fixed?: Record<FixedId, Offer[]>;
  /** Om de zoveel minuten krijgt iedereen een nieuwe lijn; 0 is uit */
  every?: number;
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
    Object.assign(card, { kind: "place", number: nextNumber(w, "place"), name, enabled: true, action: "lockers" });
  }
  // Alle kluiskaarten deelden één bezoekerslijst
  const code = old[0]!.code;
  for (const v of w.game?.visits ?? []) if (v.code === "vault") v.code = code;
}

/** Een spel van voor 0.18 kent geen lijnen en vervalt. Kaartjes, teksten en het gastenboek blijven. */
export function upgrade(w: WorldState, ctx: Ctx): WorldState {
  vaultToLockers(w);
  freePlaces(w);
  if (!w.lines) addStarters(w);
  freeStarts(w);
  if (w.game && !w.game.scripts) w.game = null;
  return w;
}

export const EVERY = 30;
const freshGame = (w: WorldState, ctx: Ctx): Game => ({
  id: randomCode(8, ctx), startedAt: ctx.now, talk: false, players: [], nextRound: (w.every ?? EVERY) > 0 ? ctx.now + (w.every ?? EVERY) * MINUTE : null,
  played: {}, scripts: {}, runs: [], vaultQuestions: {}, owners: {}, visits: [], meets: [], pings: [], push: {},
});

// ---------- verhaal ----------

export const textOf = (w: WorldState, key: TextKey): string => w.texts?.[key] ?? TEXTS[key].value;

/** Wat elke telefoon mag weten, ook voor het aanmelden */
export const publicTexts = (w: WorldState) => ({
  sender: textOf(w, "sender"), title: textOf(w, "title"), intro: textOf(w, "intro"), quiet: textOf(w, "quiet"),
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
export const owns = (w: WorldState, game: Game, playerId: string, kind: CardKind) =>
  w.cards.some((c) => c.kind === kind && game.owners[c.code] === playerId);

export const addLog = (p: Player, text: string, ctx: Ctx) => {
  p.log.unshift({ at: ctx.now, text });
  p.log.length = Math.min(p.log.length, 30);
};

const presentCount = (game: Game) => game.players.filter((p) => p.present).length;

const key = (a: string, b: string) => `${a}:${b}`;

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
    seenAt: ctx.now,
    began: [],
    tookPart: [],
    items: [],
    letters: [],
    cover: { drink: rarestFact(game, "drink", ctx), city: rarestFact(game, "city", ctx), pet: rarestFact(game, "pet", ctx) },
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

/** Gaat iemand weg, dan doet het spel niets extra's: de anderen merken het vanzelf */
export function setPresent(w: WorldState, player: Player, present: boolean, ctx: Ctx) {
  needGame(w);
  player.present = present;
  if (present) player.seenAt = ctx.now;
}

/** Bewust grof, anders schrijft elke verversing het hele spel opnieuw weg */
export function touch(player: Player, ctx: Ctx) {
  if (ctx.now - player.seenAt > 5 * MINUTE) player.seenAt = ctx.now;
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
  tick(w, game, ctx);
  for (const ping of [...game.pings]) {
    if (ping.sent || ping.at > ctx.now) continue;
    ping.sent = true;
    ping.from = textOf(w, "sender");
    // Pas nu, want het verhaal kan veranderd zijn sinds hij is klaargezet
    if (ping.kind === "hint") ping.text = textOf(w, "hint");
    ping.queue = Object.entries(game.push).filter(([, s]) => byId(game, s.playerId).present && (!ping.to || ping.to.includes(s.playerId))).map(([e]) => e);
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
  if (hidden.length > 0) {
    const least = Math.min(...hidden.map(found));
    player.notes.unshift(riddle(pick(hidden.filter((c) => found(c) === least), ctx)));
  } else giveFact(game, player, ctx);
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
  const line = w.game && nextLineTime(w, w.game, now);
  if (typeof line === "number") times.push(line);
  return times.length > 0 ? Math.max(now, Math.min(...times)) : null;
}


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

  if (player.met.includes(ownerId)) return "Jullie kennen elkaar al.";
  player.met.push(ownerId);
  owner.chips++;
  addLog(owner, `${player.name} kende je codenaam en kreeg je informatie.${hasTraces(w) ? " Jij krijgt een fiche." : ""}`, ctx);
  const note = giveFact(game, player, ctx);
  return `De codenaam klopt.${note ? ` Nieuw in je dossier: ${note}` : " Meer weet je contact ook niet."}`;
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
  if (!can(card, "lockers")) throw new GameError("Hier zijn geen kluisjes.");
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

/** Een feit over een ander, liefst een dat de speler nog niet heeft; null als er niets te vertellen valt */
export function giveFact(game: Game, player: Player, ctx: Ctx): string | null {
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
    } else if (card.content === "item" && itemOf(w, card.item)) {
      const item = itemOf(w, card.item)!;
      player.items.push(item.id);
      parts.push(item.hidden ? "Er lijkt niets te liggen." : `Je vindt iets: ${item.name}.`);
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
    const { text, first } = openSecret(w, game, player, card, ctx);
    return { kind: "secret", story: card.story ?? null, found: text, first, notices: arrive(w, game, player, code, ctx) };
  }

  if (card.kind === "prop") return { kind: "prop", name: card.name!, story: card.story ?? null, notices: arrive(w, game, player, code, ctx) };

  if (card.kind === "place") {
    return placeView(w, game, player, card, ctx, card.enabled
      ? [...arrive(w, game, player, code, ctx), ...(hasTraces(w) ? visit(w, game, player, code, ctx, card) : [])] : []);
  }

  const ownerId = game.owners[code];
  if (!ownerId) return { kind: "unclaimed", number: card.number, alreadyHasOne: owns(w, game, player.id, "pass") };
  if (ownerId === player.id) return { kind: "ownPass" };
  const owner = byId(game, ownerId);
  return {
    kind: "pass", owner: owner.name, met: player.met.includes(ownerId), blockedUntil: future(player.passTries[ownerId]?.until, ctx),
    notices: arrive(w, game, player, code, ctx),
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

/** Locaties die meespelen */
export const openPlaces = (w: WorldState) => w.cards.filter((c) => c.kind === "place" && c.enabled);
/** Doen alleen de kluisjes mee, dan speel je zonder fiches en sporen */
const hasTraces = (w: WorldState) => openPlaces(w).some((c) => !c.offers?.length || c.offers.some((o) => o.get !== "lockers"));
/** Alles met een bezoekerslijst */
const traceable = (w: WorldState): { code: string; name: string }[] =>
  hasTraces(w) ? openPlaces(w).map((c) => ({ code: c.code, name: c.name! })) : [];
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

const visitOf = (game: Game, playerId: string, code: string) =>
  game.visits.find((v) => v.code === code && v.playerId === playerId);

/** Legt het bezoek vast. Geeft meldingen terug over wat daardoor gebeurde. */
function visit(w: WorldState, game: Game, player: Player, code: string, ctx: Ctx, card: Card): string[] {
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
    if (player.disguises > 0 && !can(card, "disguise")) {
      player.disguises--;
      Object.assign(own, { trace: "disguised", alias: newCodename(game, ctx), hiddenAt: ctx.now });
      notices.push(`Je vermomming werkt. Anderen zien hier ${own.alias}.`);
    }
  }

  if (can(card, "meet")) {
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
  return notices;
}

function placeView(w: WorldState, game: Game, player: Player, card: Card, ctx: Ctx, notices: string[] = []): CardView {
  const has = (get: OfferGet) => !!card.enabled && can(card, get);
  const elsewhere = traceable(w).filter((c) => c.code !== card.code);
  return {
    kind: "place", name: card.name!, text: card.story ?? "", notices,
    active: !!card.enabled,
    visitors: visitorsAt(game, player, card.code),
    trace: visitOf(game, player.id, card.code)?.trace ?? null,
    offers: card.enabled ? (card.offers ?? []).filter((o) => OFFERS[o.get].button && !o.auto && !offerProblem(w, o) && allHold(o, game, player)).map((o) => ({
      id: o.id, label: o.label || OFFERS[o.get].button!, cost: o.cost, ...lastUse(player, card, o, ctx),
    })) : [],
    gamble: has("gamble") ? { againAt: future(player.chipAt, ctx) } : null,
    lockers: !has("lockers") ? null : game.players.filter((p) => p.present && p.id !== player.id)
      .map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    book: has("book") ? [...(w.book ?? [])].reverse() : null,
    peek: has("peek") ? { cost: card.offers!.find((o) => o.get === "peek")!.cost, places: elsewhere } : null,
    busy: !has("busy") ? null : elsewhere.map((c) => ({
      name: c.name,
      count: tracesAt(game, c.code).filter((v) => ctx.now - v.at < BUSY_WINDOW).length,
    })).sort((a, b) => b.count - a.count),
  };
}

/** Een berichtje in het gastenboek */
export function writeInBook(w: WorldState, player: Player, code: string, raw: string, ctx: Ctx): { card: CardView; message: string } {
  const game = needGame(w);
  const card = cardOf(w, code);
  if (!can(card, "book") || !card.enabled) throw new GameError("Hier ligt geen gastenboek.");
  const text = raw.trim();
  if (text.length < 1 || text.length > 500) throw new GameError("Schrijf een berichtje van 1 tot 500 tekens.");
  const book = (w.book ??= []);
  if (book.length >= MAX_BOOK) throw new GameError("Het gastenboek is vol.");
  book.push({ at: ctx.now, name: player.name, text });
  return { card: placeView(w, game, player, card, ctx), message: "Je berichtje staat in het gastenboek." };
}

/** Wat er nog mist aan een knop; spelers zien hem dan niet */
export function offerProblem(w: Pick<WorldState, "items" | "lines" | "teams" | "happenings">, o: Offer): string | null {
  for (const c of o.if ?? []) {
    const problem = condProblem(w, c);
    if (problem) return problem;
  }
  if (o.get === "team" && !w.teams?.some((t) => t.id === o.arg)) return "Kies het team.";
  if (o.get === "note" && !o.arg) return "Schrijf de tekst die je leest.";
  if (o.get === "item" && !w.items?.some((i) => i.id === o.arg)) return "Kies de spullen.";
  if (o.get !== "line") return null;
  const line = w.lines?.find((l) => l.id === o.arg);
  return !line ? "Kies een lijn." : line.on ? null : `De lijn “${line.name}” doet nu niet mee.`;
}

const usedKey = (card: Card, o: Offer) => `${card.code}:${o.id}`;
/** gone: dit kon maar één keer. againAt: vanaf dan kan het weer. */
const lastUse = (player: Player, card: Card, o: Offer, ctx: Ctx): { gone: boolean; againAt: number | null } => {
  // Een lijn doe je maar één keer, waar hij ook begint
  if (o.get === "line") return { gone: player.began.includes(o.arg), againAt: null };
  const at = player.used[usedKey(card, o)];
  return { gone: at !== undefined && o.wait === null, againAt: at !== undefined && o.wait ? future(at + o.wait * MINUTE, ctx) : null };
};

/** Geeft wat er bij een knop hoort en vertelt wat het was. Gaat het niet, dan is er ook niets betaald. */
function receive(w: WorldState, game: Game, player: Player, o: Offer, ctx: Ctx): string {
  switch (o.get) {
    case "chip": player.chips++; return "Je pakt een fiche.";
    case "picklock": player.picklocks++; return "Je hebt een loper. Daarmee open je één kluisje.";
    case "disguise": player.disguises++; return "Je hebt een vermomming: een zonnebril met een snor eraan.";
    case "note": if (!player.notes.includes(o.arg)) player.notes.unshift(o.arg); return o.arg;
    case "team": joinTeam(w, player, o.arg); return endDot(`Je hoort nu bij: ${w.teams!.find((t) => t.id === o.arg)!.name}`);
    case "line": takeLine(w, game, player, o.arg, ctx); return "Je hebt een nieuwe opdracht.";
    case "item": {
      const item = itemOf(w, o.arg)!;
      player.items.push(item.id);
      return item.hidden ? "Er lijkt niets te liggen." : `Je hebt nu: ${item.name}.${item.text ? ` ${item.text}` : ""}`;
    }
    case "hint": {
      const note = giveFact(game, player, ctx);
      if (!note) throw new GameError(o.cost > 0 ? "Er is niets nieuws te weten. Je houdt je fiches." : "Er is hier niets nieuws te weten.");
      return note;
    }
    default: throw new GameError("Dat kan hier niet.");
  }
}

export type PlaceMove =
  | { what: "use"; offer: string }
  | { what: "wipe" }
  | { what: "collect" }
  | { what: "peek"; place: string }
  | { what: "bet"; color: "rood" | "zwart" };

export function actAtPlace(w: WorldState, player: Player, code: string, move: PlaceMove, ctx: Ctx): { card: CardView; message: string } {
  const game = needGame(w);
  const card = cardOf(w, code);
  if (card.kind !== "place" || !card.enabled) throw new GameError("Deze locatie is dicht.");
  const own = visitOf(game, player.id, code);
  if (!own) throw new GameError("Scan de locatie eerst.");
  const done = (message: string) =>
    ({ card: placeView(w, game, player, card, ctx), message });
  const checkChips = (chips: number) => {
    if (player.chips < chips) throw new GameError(chips === 1 ? "Je hebt geen fiche." : `Je hebt niet genoeg fiches. Dit kost er ${chips}.`);
  };
  const pay = (chips: number) => {
    checkChips(chips);
    player.chips -= chips;
  };

  if (move.what === "wipe") {
    if (own.trace === "wiped") throw new GameError("Je spoor is hier al weg.");
    pay(1);
    delete own.alias;
    Object.assign(own, { trace: "wiped", hiddenAt: ctx.now });
    return done("Je spoor is gewist. Je bent hier nooit geweest.");
  }
  const only = (wanted: OfferGet) => {
    if (!can(card, wanted)) throw new GameError("Dat kan hier niet.");
  };

  switch (move.what) {
    case "collect":
    case "bet": {
      only("gamble");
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
    case "peek": {
      only("peek");
      const place = traceable(w).find((c) => c.code === move.place && c.code !== code);
      if (!place) throw new GameError("Kies een andere locatie.");
      pay(card.offers!.find((o) => o.get === "peek")!.cost);
      const names = visitorsAt(game, player, place.code).map((v) => v.name);
      return done(names.length > 0 ? `${place.name}: ${names.join(", ")}.` : `${place.name}: daar is niemand gezien.`);
    }
    case "use": {
      const o = card.offers?.find((x) => x.id === move.offer);
      if (!o || !OFFERS[o.get].button || o.auto || offerProblem(w, o) || !allHold(o, game, player)) throw new GameError("Dat kan hier niet.");
      const { gone, againAt } = lastUse(player, card, o, ctx);
      if (gone) throw new GameError("Dat kon hier maar één keer.");
      if (againAt) throw new GameError("Dat kan nog niet. Kom later terug.");
      checkChips(o.cost);
      const message = receive(w, game, player, o, ctx);
      pay(o.cost);
      player.used[usedKey(card, o)] = ctx.now;
      return done(message);
    }
  }
}

// ---------- weergaven ----------

const canReach = (game: Game, id: string) => Object.values(game.push).some((s) => s.playerId === id);

/** Wat een speler op zak heeft en daarvan weet */
function carried(w: WorldState, player: Player): MeView["items"] {
  const count = (id: string) => player.items.filter((x) => x === id).length;
  return [
    ...[...new Set(player.items)].flatMap((id) => {
      const i = itemOf(w, id);
      return !i || i.hidden ? [] : [{ name: i.name, text: i.text, icon: i.icon ?? "", use: i.use ?? "", count: count(id) }];
    }),
    { name: "Loper", text: "Past op elk kluisje. Eén keer.", icon: "🗝️", use: "Breek in bij een kluisje zonder de vraag te beantwoorden.", count: player.picklocks },
    { name: "Vermomming", text: "Een zonnebril met een snor eraan.", icon: "🥸", use: "Bij je volgende bezoek aan een locatie laat je een valse codenaam achter. Dat gaat vanzelf.", count: player.disguises },
  ].filter((i) => i.count > 0);
}

export function meView(w: WorldState, player: Player, ctx: Ctx): MeView {
  const game = needGame(w);
  return {
    talk: game.talk,
    name: player.name, present: player.present, recovery: player.recovery, reachable: canReach(game, player.id),
    codename: player.codename, team: teamView(w, player),
    cover: FACT_KEYS.map((f) => factView(player, f)),
    hasPass: owns(w, game, player.id, "pass"),
    items: carried(w, player),
    chips: hasTraces(w) ? player.chips : null,
    ...questsOf(w, game, player, ctx),
    known: game.players
      .filter((p) => player.cracked.includes(p.id) || player.met.includes(p.id))
      .map((p) => ({ name: p.name, codename: p.codename })),
    messages: [
      ...game.pings.filter((p) => p.sent && !p.hidden && (!p.to || p.to.includes(player.id))).map(({ at, text, from }) => ({ at, text, from: from ?? null })),
      ...player.letters.map((l) => ({ ...l, from: null })),
    ].sort((a, b) => b.at - a.at).slice(0, 60),
    notes: player.notes,
    log: player.log,
    guests: game.players.filter((p) => p.present).map((p) => p.name).sort((a, b) => a.localeCompare(b)),
  };
}

// ---------- beheer ----------

const nextNumber = (w: WorldState, kind: CardKind) =>
  Math.max(0, ...w.cards.filter((c) => c.kind === kind).map((c) => c.number)) + 1;

function nextLockersName(w: WorldState): string {
  const name = "De kluisjes";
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

function checkName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 30) throw new GameError("Geef een naam van 1 tot 30 tekens.");
  return name;
}

function addPlace(w: WorldState, place: Required<Pick<Card, "name" | "enabled" | "offers" | "story">>, ctx: Ctx, spot?: string) {
  addCard(w, "place", ctx);
  Object.assign(w.cards.at(-1)!, place);
  newSpot(w, w.cards.at(-1)!, spot);
}
function addExample(w: WorldState, id: string, ctx: Ctx) {
  const x = EXAMPLES.find((e) => e.id === id)!;
  addPlace(w, { name: x.name, enabled: true, offers: structuredClone(x.offers), story: x.text }, ctx, id);
}

const cleanStory = (story: string) => story.trim().slice(0, 500) || undefined;

export const MAX_OFFERS = 30;
export function cleanOffers(raw: unknown, max = MAX_OFFERS): Offer[] {
  const list = (Array.isArray(raw) ? raw as Record<string, unknown>[] : []).filter((o) => !!o && typeof o === "object");
  if (list.length > max) throw new GameError(`Hier passen hooguit ${max} dingen.`);
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const whole = (v: unknown, max: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max ? v as number : 0);
  const offers = list.map((o): Offer => ({
    id: text(o.id, 40), get: OFFER_GETS.find((g) => g === o.get) ?? "hint", arg: text(o.arg, 400),
    label: text(o.label, 40), cost: whole(o.cost, 20), wait: o.wait === null ? null : whole(o.wait, 1440),
  })).map((o, i): Offer => {
    const given = list[i]!;
    const conds = (Array.isArray(given.if) ? given.if as Record<string, unknown>[] : []).slice(0, 6)
      .flatMap((c): Cond[] => { const is = (Object.keys(CONDS) as CondKind[]).find((k) => k === c?.is); return is ? [{ is, arg: text(c.arg, 40) }] : []; });
    // Een lijn die vanzelf begint, heeft geen knop en dus ook geen prijs
    return { ...o, ...(o.get === "line" && given.auto === true ? { auto: true, cost: 0, label: "", wait: null } : {}), ...(conds.length > 0 ? { if: conds } : {}) };
  });
  if (offers.some((o) => !o.id) || new Set(offers.map((o) => o.id)).size < offers.length) throw new GameError("Twee knoppen hebben dezelfde code.");
  const twice = offers.find((o, i) => !OFFERS[o.get].button && offers.findIndex((x) => x.get === o.get) < i);
  if (twice) throw new GameError(`“${OFFERS[twice.get].label}” kan maar één keer op een locatie.`);
  return offers;
}

export const admin = {
  /** Leeg of gelijk aan de beginwaarde betekent: gebruik de beginwaarde */
  setTexts(w: WorldState, input: Record<string, unknown>) {
    const next = { ...w.texts };
    for (const key of TEXT_KEYS) {
      const raw = input[key];
      if (raw === undefined) continue;
      if (typeof raw !== "string" || raw.length > 4000) throw new GameError(`De tekst bij “${TEXTS[key].label}” is te lang.`);
      const text = raw.split("\n").map((l) => l.trim()).filter(Boolean).join(" ");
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
    const first = w.cards.length === 0;
    const passes = count("pass") > 0 ? 0 : FIRST_PASSES;
    for (const kind of ["game", "door"] as const) if (count(kind) === 0) addCard(w, kind, ctx);
    for (let i = 0; i < passes; i++) addCard(w, "pass", ctx);
    while (count("secret") < 2) addCard(w, "secret", ctx);
    if (first) addExample(w, "KLUISJES", ctx);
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
  /** De voorbeelden, voor een allereerste spel */
  addPlaces(w: WorldState, ctx: Ctx) {
    for (const x of EXAMPLES) if (!w.cards.some((c) => c.kind === "place" && c.name === x.name)) addExample(w, x.id, ctx);
  },
  /** Een echt voorwerp dat meespeelt, zoals een koffer. Zonder lijn doet de kaart niets. */
  addProp(w: WorldState, rawName: string, spot: string | null, ctx: Ctx) {
    const name = checkName(rawName);
    addCard(w, "prop", ctx);
    const card = w.cards.at(-1)!;
    card.name = name;
    const known = w.spots?.find((s) => s.id === spot);
    if (known) { known.card = card.code; handOver(w, known); }
    else newSpot(w, card);
  },
  setProp(w: WorldState, code: string, name: string, story: string) {
    const card = cardOf(w, code);
    if (card.kind !== "prop") throw new GameError("Dit is geen voorwerp.");
    const next = checkName(name);
    keepSpot(w, card, next);
    Object.assign(card, { name: next, story: cleanStory(story) });
  },
  /** Een nieuwe of aangepaste locatie. Zonder code is hij nieuw. */
  savePlace(w: WorldState, raw: Record<string, unknown>, ctx: Ctx) {
    const said = (k: string) => (typeof raw[k] === "string" ? raw[k] : "");
    const name = checkName(said("name"));
    const enabled = raw.enabled === true;
    const code = said("code");
    if (w.cards.some((c) => c.kind === "place" && c.code !== code && c.name!.toLowerCase() === name.toLowerCase())) throw new GameError("Er is al een locatie met deze naam.");
    const next = { name, enabled, offers: cleanOffers(raw.offers), story: said("story").trim().slice(0, 500) };
    if (!code) return addPlace(w, next, ctx);
    const card = cardOf(w, code);
    if (card.kind !== "place") throw new GameError("Dit is geen locatie.");
    if (!enabled && cardBusy(w, code)) throw new GameError("Iemand heeft deze locatie nu nodig voor een opdracht. Probeer het later.");
    keepSpot(w, card, name);
    Object.assign(card, next);
  },
  /** Welke lijnen hier beginnen: vast, of op een voorwerp of geheime kaart */
  saveStarts(w: WorldState, from: string, raw: unknown) {
    const list = startsAt(w, from);
    if (!list || (!(from in FIXED) && cardOf(w, from).kind === "place")) throw new GameError("Hier kan geen lijn beginnen.");
    const next = cleanOffers(raw, 80).filter((o) => o.get === "line");
    list.splice(0, list.length, ...next.map((o) => ({ ...o, auto: true, label: "", cost: 0, wait: null })));
  },
  /** Een locatie kan altijd weg. Wat daar nog moest gebeuren, vervalt. */
  deleteCard(w: WorldState, code: string, ctx: Ctx) {
    const card = cardOf(w, code);
    if (card.kind === "place") closeAt(w, code, ctx);
    const inUse = (card.kind === "pass" && w.game?.owners[code]) || cardBusy(w, code);
    if (inUse) throw new GameError("Dit kaartje is in gebruik in het huidige spel.");
    w.cards.splice(w.cards.indexOf(card), 1);
    forgetSpot(w, card);
  },
  setWritten(w: WorldState, code: string, written: boolean) {
    cardOf(w, code).written = written;
  },
  setSecret(w: WorldState, code: string, place: string, content: string, story: string, item = "") {
    const card = cardOf(w, code);
    if (card.kind !== "secret") throw new GameError("Dit is geen geheime kaart.");
    if (content !== "hint" && content !== "picklock" && content !== "item" && content !== "none") throw new GameError("Onbekende inhoud.");
    card.place = place.trim().slice(0, 120);
    if (content === "item" && !itemOf(w, item)) throw new GameError("Kies welke spullen erbij liggen.");
    card.content = content;
    if (content === "item") card.item = item;
    else delete card.item;
    card.story = cleanStory(story);
  },
  newGame(w: WorldState, ctx: Ctx) {
    // Wat je voor vanavond hebt klaargezet, blijft staan
    w.game = { ...freshGame(w, ctx), pings: w.game?.pings.filter((p) => !p.sent) ?? [] };
  },
  setEvery(w: WorldState, minutes: number, ctx: Ctx) {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 240) throw new GameError("Kies 0 tot 240 minuten.");
    w.every = minutes;
    if (w.game) w.game.nextRound = minutes > 0 ? ctx.now + minutes * MINUTE : null;
  },
  /** Napraten: iedereen mag zijn dossier laten zien. Wat nog klaarstond, komt niet meer. */
  setTalk(w: WorldState, talk: boolean) {
    const game = needGame(w);
    game.talk = talk;
    if (talk) stopRuns(game);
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
  ...linesAdmin,
  /** Alles, ook wie wat doet: de beheerder kan ingrijpen en iedereen overnemen */
  view(w: WorldState, ctx: Ctx): AdminView {
    const g = w.game;
    return {
      now: ctx.now,
      texts: Object.fromEntries(TEXT_KEYS.map((k) => [k, textOf(w, k)])) as Record<TextKey, string>,
      ...linesView(w, ctx),
      cards: w.cards.map((c) => ({
        // Kluiskaarten uit een eerdere versie konden een eigenaar hebben; die telt niet meer
        ...c, owner: c.kind === "pass" && g?.owners[c.code] ? byId(g, g.owners[c.code]!).name : null,
      })),
      game: g && {
        talk: g.talk, nextRound: g.nextRound,
        pings: g.pings.filter((p) => !p.to).map(({ queue, ...p }) => ({ ...p, waiting: queue.length })).sort((a, b) => a.at - b.at),
        players: g.players.map((p) => ({
          id: p.id, name: p.name, present: p.present, recovery: p.recovery,
          reachable: canReach(g, p.id),
          hasPass: owns(w, g, p.id, "pass"), test: !!p.test, codename: p.codename, items: p.items, team: p.team ?? null, finished: p.finished ?? [], began: p.began,
          open: g.runs.flatMap((r) => r.quests).filter((q) => q.playerId === p.id && q.state === "open").length,
        })),
      },
    };
  },
};

function teamView(w: WorldState, player: Player): MeView["team"] {
  const team = w.teams?.find((t) => t.id === player.team);
  return team ? { name: team.name, text: team.text ?? "" } : null;
}
