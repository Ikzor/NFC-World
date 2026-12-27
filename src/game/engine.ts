// Alle spelregels. Geen netwerk, opslag of klok: tijd en toeval komen binnen via Ctx,
// zodat elke regel te testen is.
import {
  CODENAME_FIRST, CODENAME_LAST, FACT_KEYS, FACTS, HEROES, LETTERS, PLACE_ACTIONS, PLACES, WORDS, type FactKey, type PlaceAction,
} from "./content";
import type { AdminView, CardView, MeView, MissionView } from "./views";

export type CardKind = "game" | "pass" | "vault" | "secret" | "place";
export type SecretContent = "hint" | "picklock";
export type MissionType = "contact" | "intercept" | "search" | "regular" | "shadow" | "word" | "toast";
export type Phase = "lobby" | "round" | "break" | "finished";

export const TOTAL_ROUNDS = 3;
const MINUTE = 60_000;
const VAULT_BLOCK = 15 * MINUTE;
const PASS_BLOCK = 5 * MINUTE;
const PASS_TRIES = 3;
const MAX_PLAYERS = 60;
const MAX_DEVICES = 3;
const MAX_PINGS = 50;
const MAX_CARDS = 200;
const TESTERS = ["Test Anna", "Test Bram", "Test Chris", "Test Dewi"];
const POINTS = { first: 3, late: 1, contact: 1, side: 2, vaultAlarm: 1 };
const START_CHIPS = 2;
const CHIP_EVERY = 15 * MINUTE;
const BUSY_WINDOW = 30 * MINUTE;
const MEET_WINDOW = 2 * MINUTE;
const TOAST_WINDOW = 2 * MINUTE;
const TOAST_SIZE = 3;
/** De algemene kluis houdt ook een bezoekerslijst bij; alle kluiskaarten delen er een */
const VAULT = "vault";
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
}

/** Per speler, locatie en ronde alleen het laatste bezoek */
export interface Visit {
  code: string;
  playerId: string;
  round: number;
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
  /** Verstopte de geheime kaarten en krijgt daarom liever geen zoekopdracht */
  knowsPlaces: boolean;
  score: number;
  cover: Record<FactKey, string>;
  factOffset: number;
  codenames: Record<number, string>;
  picklocks: number;
  secretsSeen: string[];
  notes: string[];
  log: { at: number; text: string }[];
  /** "ronde:spelerId" van gekraakte accounts */
  cracked: string[];
  vaultBlocks: Record<string, number>;
  passTries: Record<string, { count: number; until: number }>;
  chips: number;
  disguises: number;
  /** Vanaf wanneer je weer aan de roulettetafel mag */
  chipAt: number;
  /** "ronde:kaartcode" -> hoe vaak de actie daar is gedaan */
  used: Record<string, number>;
}

export interface Mission {
  round: number;
  playerId: string;
  type: MissionType;
  contactId: string | null;
  candidates: string[];
  secretCode: string | null;
  assignedAt: number;
  bonusHints: number;
  reportedGone: boolean;
  done: boolean;
  points: number;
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
  roundMinutes: number;
  hintMinutes: number;
  round: number;
  roundEndsAt: number;
  finished: boolean;
  players: Player[];
  missions: Mission[];
  /** "ronde:contactId" -> wie er het eerst was */
  deliveries: Record<string, string>;
  vaultOptions: Record<string, string[]>;
  /** kaartcode -> spelerId */
  owners: Record<string, string>;
  visits: Visit[];
  letters: { code: string; at: number; text: string }[];
  /** "ronde:spelerId:spelerId" van ontmoetingen in de tuin */
  meets: string[];
  pings: Ping[];
  /** pushadres -> van wie en hoe te versleutelen; één telefoon heeft er één */
  push: Record<string, { playerId: string; p256dh: string; auth: string }>;
}

/** Bericht dat iedereen tegelijk krijgt */
export interface Ping {
  id: string;
  at: number;
  text: string;
  sent: boolean;
  /** Pushadressen die nog aan de beurt zijn */
  queue: string[];
  reached: number;
  failed: number;
}

export interface WorldState {
  cards: Card[];
  game: Game | null;
}

/** Fout met een tekst die de speler mag zien */
export class GameError extends Error {}

export const emptyWorld = (): WorldState => ({ cards: [], game: null });

/** Vult aan wat een spel uit een oudere versie nog niet had */
export function upgrade(w: WorldState): WorldState {
  if (w.game) {
    w.game.visits ??= [];
    w.game.letters ??= [];
    w.game.meets ??= [];
    w.game.pings ??= [];
    w.game.push ??= {};
    for (const p of w.game.players) {
      p.chips ??= START_CHIPS;
      p.disguises ??= 0;
      p.chipAt ??= 0;
      p.used ??= {};
    }
  }
  return w;
}

// ---------- hulpjes ----------

const pick = <T>(list: T[], ctx: Ctx): T => {
  if (list.length === 0) throw new Error("pick uit lege lijst");
  return list[Math.floor(ctx.rand() * list.length)]!;
};

const shuffle = <T>(list: T[], ctx: Ctx): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

// Zonder tekens die op elkaar lijken (0/o, 1/l/i)
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
const randomCode = (length: number, ctx: Ctx) =>
  Array.from({ length }, () => ALPHABET[Math.floor(ctx.rand() * ALPHABET.length)]).join("");

const normalize = (s: string) =>
  s.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase();

export function phaseOf(game: Game, now: number): Phase {
  if (game.finished) return "finished";
  if (game.round === 0) return "lobby";
  if (now < game.roundEndsAt) return "round";
  return game.round >= TOTAL_ROUNDS ? "finished" : "break";
}

const needGame = (w: WorldState): Game => {
  if (!w.game) throw new GameError("Er loopt nog geen spel. Vraag de gastheer of gastvrouw om er een te starten.");
  return w.game;
};
const needRound = (game: Game, ctx: Ctx) => {
  if (phaseOf(game, ctx.now) !== "round") throw new GameError("Er is nu geen ronde bezig.");
};
const byId = (game: Game, id: string): Player => {
  const p = game.players.find((x) => x.id === id);
  if (!p) throw new GameError("Deze speler bestaat niet.");
  return p;
};
const cardOf = (w: WorldState, code: string): Card => {
  const c = w.cards.find((x) => x.code === code);
  if (!c) throw new GameError("Dit kaartje hoort niet bij het spel.");
  return c;
};
const owns = (w: WorldState, game: Game, playerId: string, kind: CardKind) =>
  w.cards.some((c) => c.kind === kind && game.owners[c.code] === playerId);

const addLog = (p: Player, text: string, ctx: Ctx) => {
  p.log.unshift({ at: ctx.now, text });
  p.log.length = Math.min(p.log.length, 30);
};

const presentCount = (game: Game) => game.players.filter((p) => p.present).length;

const key = (round: number, playerId: string) => `${round}:${playerId}`;

function newCodename(game: Game, ctx: Ctx): string {
  const used = new Set(game.players.flatMap((p) => Object.values(p.codenames)));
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

/** Feit 0 is de kluisvraag van deze ronde; 1 en 2 gaan als aanwijzing naar jagers. */
const factFor = (p: Player, round: number, index: number): FactKey =>
  FACT_KEYS[(p.factOffset + round + index) % FACT_KEYS.length]!;

const factView = (p: Player, fact: FactKey) => ({ label: FACTS[fact].label, value: p.cover[fact] });

// ---------- spelers ----------

export function join(w: WorldState, code: string, rawName: string, ctx: Ctx): Player {
  const game = needGame(w);
  if (cardOf(w, code).kind !== "game") throw new GameError("Meld je aan met de gamekaart bij de deur.");
  if (phaseOf(game, ctx.now) === "finished") throw new GameError("Dit spel is al afgelopen.");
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
    score: 0,
    cover: { drink: rarestFact(game, "drink", ctx), city: rarestFact(game, "city", ctx), pet: rarestFact(game, "pet", ctx) },
    factOffset: Math.floor(ctx.rand() * 3),
    codenames: {},
    picklocks: 0,
    secretsSeen: [],
    notes: [],
    log: [],
    cracked: [],
    vaultBlocks: {},
    passTries: {},
    chips: START_CHIPS,
    disguises: 0,
    chipAt: 0,
    used: {},
  };
  if (game.round > 0) player.codenames[game.round] = newCodename(game, ctx);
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
  if (present || phaseOf(game, ctx.now) !== "round") return;
  // De jagers op deze speler krijgen samen een nieuw contact
  for (const m of game.missions.filter((m) => m.round === game.round && !m.done && !m.claimed && m.targetId === player.id)) {
    game.missions.splice(game.missions.indexOf(m), 1);
    addLog(byId(game, m.playerId), "Je doelwit is vertrokken. Je krijgt een andere opdracht.", ctx);
  }
  const hunters = openMissionsOn(game, player.id);
  const hunterIds = hunters.map((m) => m.playerId);
  const shared = eligibleContacts(w, game, [...hunterIds, player.id]);
  const next = shared.length > 0 ? bestContact(game, shared, ctx) : null;
  for (const m of hunters) {
    moveMission(w, game, m, next, ctx);
    addLog(byId(game, m.playerId), "Je contact is vertrokken. Je opdracht is aangepast.", ctx);
  }
}

// ---------- berichten ----------

export function subscribePush(w: WorldState, player: Player, sub: { endpoint: string; p256dh: string; auth: string }) {
  const { push } = needGame(w);
  push[sub.endpoint] = { playerId: player.id, p256dh: sub.p256dh, auth: sub.auth };
  const mine = Object.keys(push).filter((e) => push[e]!.playerId === player.id);
  for (const old of mine.filter((e) => e !== sub.endpoint).slice(0, -(MAX_DEVICES - 1))) delete push[old];
}

/** Verstuurt wat aan de beurt is: spelers zien het meteen, de pushadressen gaan in de wachtrij. */
export function releasePings(w: WorldState, now: number) {
  const game = w.game;
  for (const ping of game?.pings ?? []) {
    if (ping.sent || ping.at > now) continue;
    ping.sent = true;
    ping.queue = Object.entries(game!.push).filter(([, s]) => byId(game!, s.playerId).present).map(([e]) => e);
  }
}

/** Haalt de volgende adressen uit de wachtrij. Eruit voor het versturen, want liever niet dan dubbel. */
export function takePushes(w: WorldState, max: number): { pingId: string; text: string; sub: { endpoint: string; p256dh: string; auth: string } }[] {
  const game = w.game;
  const out: ReturnType<typeof takePushes> = [];
  for (const ping of game?.pings ?? [])
    for (const endpoint of ping.queue.splice(0, max - out.length)) {
      const s = game!.push[endpoint];
      if (s) out.push({ pingId: ping.id, text: ping.text, sub: { endpoint, p256dh: s.p256dh, auth: s.auth } });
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
  return times.length > 0 ? Math.max(now, Math.min(...times)) : null;
}

// ---------- opdrachten ----------

const openMissionsOn = (game: Game, contactId: string) =>
  game.missions.filter((m) => m.round === game.round && !m.done && m.contactId === contactId);

/** Alleen wie er is en een pas heeft, kan een contact zijn */
const eligibleContacts = (w: WorldState, game: Game, exclude: string[]) =>
  game.players.filter((p) => p.present && !exclude.includes(p.id) && owns(w, game, p.id, "pass"));

/** Liefst iemand die nog geen contact is en nog weinig is geweest */
function bestContact(game: Game, options: Player[], ctx: Ctx): Player {
  const weight = (p: Player) => {
    const delivered = game.deliveries[key(game.round, p.id)] ? 10_000 : 0;
    const busy = game.missions.filter((m) => m.round === game.round && m.contactId === p.id).length * 100;
    const before = new Set(game.missions.filter((m) => m.contactId === p.id).map((m) => m.round)).size;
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
  const fresh = usable.filter((c) => !player.secretsSeen.includes(c.code) && !searchedBefore(c));
  return fresh.length > 0 ? pick(fresh, ctx) : null;
}

const newMission = (game: Game, player: Player, type: MissionType, ctx: Ctx): Mission => ({
  round: game.round, playerId: player.id, type, contactId: null, candidates: [], secretCode: null,
  assignedAt: ctx.now, bonusHints: 0, reportedGone: false, done: false, points: 0,
});

/** Een opdracht buiten de jacht op een contact. De nieuwe horen bij de laag locaties. */
function sideMission(w: WorldState, game: Game, player: Player, ctx: Ctx): Mission | null {
  const options: Mission[] = [];
  const add = (type: MissionType, extra: Partial<Mission>) =>
    options.push({ ...newMission(game, player, type, ctx), ...extra });

  const secret = searchCard(w, game, player, ctx);
  if (secret && !player.knowsPlaces) add("search", { secretCode: secret.code });
  const places = traceable(w);
  const others = game.players.filter((p) => p.present && p.id !== player.id);
  if (places.length > 0 && others.length > 0) {
    add("word", { targetId: pick(others, ctx).id, word: pick(WORDS, ctx) });
    if (others.length >= 3) add("toast", { word: pick(HEROES, ctx), toasts: {} });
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

function finishMission(player: Player, m: Mission, points: number) {
  m.done = true;
  m.points = points;
  player.score += points;
}

function setContact(game: Game, m: Mission, contact: Player, ctx: Ctx) {
  // Met zijn tweeën valt er niet te raden wie het is. De codenaam achterhalen blijft wel een klus.
  if (m.type === "contact" && presentCount(game) < 3) m.type = "intercept";
  m.contactId = contact.id;
  m.candidates = m.type === "contact" ? candidatesFor(game, m.playerId, contact, ctx) : [];
}

export const missionOf = (game: Game, playerId: string): Mission | undefined =>
  game.missions.find((m) => m.round === game.round && m.playerId === playerId);

/** Verdeelt pas een opdracht als de speler kijkt, zodat niemand op een afwezige wacht. */
export function ensureMission(w: WorldState, game: Game, player: Player, ctx: Ctx) {
  if (phaseOf(game, ctx.now) !== "round" || !player.present || missionOf(game, player.id)) return;

  const here = eligibleContacts(w, game, [player.id]);
  const active = game.missions.filter((m) => m.round === game.round && m.contactId);
  const isFree = (p: Player) => !active.some((m) => m.contactId === p.id);

  // 1. Een contact waar nog maar één kant van de puzzel op zit
  const halfOpen = here.flatMap((p): { p: Player; type: "contact" | "intercept" }[] => {
    if (game.deliveries[key(game.round, p.id)]) return [];
    const types = active.filter((m) => m.contactId === p.id).map((m) => m.type);
    if (types.length === 0) return [];
    if (!types.includes("contact")) return [{ p, type: "contact" }];
    if (!types.includes("intercept")) return [{ p, type: "intercept" }];
    return [];
  });
  // 2. Een nieuw contact, tot elk contact twee jagers kan hebben. Met locaties blijft er ruimte voor andere opdrachten.
  const contacts = new Set(active.map((m) => m.contactId)).size;
  const present = presentCount(game);
  const maxContacts = openPlaces(w).length > 0 ? Math.max(1, Math.floor(present * 0.4)) : Math.floor(present / 2);
  const fresh = here.filter(isFree);
  // 3. Anders zoeken, en als dat niet kan toch een contact
  const side = sideMission(w, game, player, ctx);

  let mission: Mission;
  if (halfOpen.length > 0) {
    const slot = pick(halfOpen, ctx);
    mission = newMission(game, player, slot.type, ctx);
    setContact(game, mission, slot.p, ctx);
  } else if (fresh.length > 0 && contacts < maxContacts) {
    mission = newMission(game, player, ctx.rand() < 0.5 ? "contact" : "intercept", ctx);
    setContact(game, mission, bestContact(game, fresh, ctx), ctx);
  } else if (side && (side.type !== "search" || !player.knowsPlaces || here.length === 0)) {
    mission = side;
  } else if (here.length > 0) {
    mission = newMission(game, player, ctx.rand() < 0.5 ? "contact" : "intercept", ctx);
    setContact(game, mission, bestContact(game, here, ctx), ctx);
  } else {
    return; // Nog niemand om op te jagen; volgende keer opnieuw proberen
  }
  game.missions.push(mission);
}

function moveMission(w: WorldState, game: Game, m: Mission, next: Player | null, ctx: Ctx) {
  const hunter = byId(game, m.playerId);
  const old = m.contactId!;
  let contact = next;
  if (!contact) {
    const options = eligibleContacts(w, game, [hunter.id, old]);
    contact = options.length > 0 ? bestContact(game, options, ctx) : null;
  }
  m.assignedAt = ctx.now;
  m.bonusHints = 0;
  if (contact) return setContact(game, m, contact, ctx);
  const side = sideMission(w, game, hunter, ctx);
  if (side) {
    Object.assign(m, side, { reportedGone: m.reportedGone });
  } else {
    // Niets mogelijk: haal de opdracht weg, dan komt er een nieuwe zodra het kan
    game.missions.splice(game.missions.indexOf(m), 1);
  }
}

export function reportGone(w: WorldState, player: Player, ctx: Ctx): string {
  const game = needGame(w);
  needRound(game, ctx);
  const m = missionOf(game, player.id);
  if (!m || m.done) throw new GameError("Je hebt nu geen opdracht om te ruilen.");
  if (m.reportedGone) throw new GameError("Dit kan maar één keer per opdracht.");
  if (!m.contactId) {
    const other = sideMission(w, game, player, ctx);
    if (!other || other.type === m.type) throw new GameError("Er is nu geen andere opdracht.");
    game.missions[game.missions.indexOf(m)] = { ...other, reportedGone: true };
    return "Je hebt een andere opdracht.";
  }
  if (eligibleContacts(w, game, [player.id, m.contactId]).length === 0 && !sideMission(w, game, player, ctx))
    throw new GameError("Er is nu niemand anders om op te jagen.");
  m.reportedGone = true;
  moveMission(w, game, m, null, ctx);
  return "Je opdracht is aangepast.";
}

const hintLevel = (game: Game, m: Mission, ctx: Ctx) =>
  m.bonusHints + (ctx.now >= m.assignedAt + game.hintMinutes * MINUTE ? 1 : 0);

// ---------- kaarten scannen ----------

export function answerPass(w: WorldState, player: Player, code: string, spoken: string, ctx: Ctx): string {
  const game = needGame(w);
  needRound(game, ctx);
  const ownerId = game.owners[code];
  if (cardOf(w, code).kind !== "pass" || !ownerId) throw new GameError("Deze pas is nog van niemand.");
  if (ownerId === player.id) throw new GameError("Dit is je eigen pas.");
  const owner = byId(game, ownerId);

  const tries = player.passTries[ownerId] ?? { count: 0, until: 0 };
  if (tries.until > ctx.now) throw new GameError("Te vaak fout. Probeer het over een paar minuten opnieuw.");
  if (normalize(spoken) !== normalize(owner.codenames[game.round] ?? "?")) {
    tries.count++;
    if (tries.count >= PASS_TRIES) Object.assign(tries, { count: 0, until: ctx.now + PASS_BLOCK });
    player.passTries[ownerId] = tries;
    return "Die codenaam klopt niet.";
  }
  delete player.passTries[ownerId];

  const m = missionOf(game, player.id);
  if (!m || m.contactId !== ownerId) return "De codenaam klopt, maar je hebt hier geen opdracht.";
  if (m.done) return "Deze informatie heb je al.";
  const deliveryKey = key(game.round, ownerId);
  const first = !game.deliveries[deliveryKey];
  finishMission(player, m, first ? POINTS.first : POINTS.late);
  if (first) {
    game.deliveries[deliveryKey] = player.id;
    owner.score += POINTS.contact;
    addLog(owner, `${player.name} kende je codenaam en kreeg je informatie. Jij krijgt 1 punt.`, ctx);
    return `Gelukt! Jij was de eerste: ${POINTS.first} punten.`;
  }
  return `Iemand was je voor. Je krijgt ${POINTS.late} punt.`;
}

function vaultQuestion(game: Game, owner: Player, ctx: Ctx) {
  const fact = factFor(owner, game.round, 0);
  // Bewaard, anders verraadt opnieuw laden welk antwoord steeds terugkomt
  const options = (game.vaultOptions[key(game.round, owner.id)] ??= (() => {
    const right = owner.cover[fact];
    const inPlay = new Set(game.players.map((p) => p.cover[fact]));
    const wrong = shuffle(FACTS[fact].options.filter((v) => v !== right), ctx);
    wrong.sort((a, b) => Number(inPlay.has(b)) - Number(inPlay.has(a)));
    return shuffle([right, ...wrong.slice(0, 3)], ctx);
  })());
  return { fact, options };
}

/** Inbreken op het account van een ander. Elke kluiskaart geeft toegang tot dezelfde algemene kluis. */
export function crackVault(
  w: WorldState, player: Player, code: string, ownerId: string, attempt: { answer: string } | "picklock", ctx: Ctx,
): string {
  const game = needGame(w);
  needRound(game, ctx);
  if (cardOf(w, code).kind !== "vault") throw new GameError("Dit is niet de kluis.");
  if (ownerId === player.id) throw new GameError("Dit is je eigen account.");
  const owner = byId(game, ownerId);
  const crackKey = key(game.round, ownerId);
  if (player.cracked.includes(crackKey)) return "Dit account had je al gekraakt.";

  if (attempt === "picklock") {
    if (player.picklocks < 1) throw new GameError("Je hebt geen loper.");
    player.picklocks--;
  } else {
    if ((player.vaultBlocks[ownerId] ?? 0) > ctx.now) throw new GameError("Dit account zit nog dicht voor jou.");
    const { fact, options } = vaultQuestion(game, owner, ctx);
    if (!options.includes(attempt.answer)) throw new GameError("Kies een van de antwoorden.");
    if (attempt.answer !== owner.cover[fact]) {
      player.vaultBlocks[ownerId] = ctx.now + VAULT_BLOCK;
      owner.score += POINTS.vaultAlarm;
      addLog(owner, `Alarm! ${player.name} probeerde in te breken op je account. Jij krijgt 1 punt.`, ctx);
      return "Fout! Dit account blijft 15 minuten dicht voor jou, en de eigenaar weet dat jij het was.";
    }
  }
  player.cracked.push(crackKey);
  addLog(owner, "Er is ingebroken op je account. Iemand kent nu je codenaam.", ctx);
  return "Gekraakt!";
}

/** Extra hint bij een opdracht op een contact; false als er niets meer te hinten valt */
function giveHint(game: Game, player: Player, ctx: Ctx): boolean {
  const m = missionOf(game, player.id);
  if (!m || m.done || !m.contactId || hintLevel(game, m, ctx) >= 2) return false;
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
  needRound(game, ctx);
  const parts: string[] = [];
  const m = missionOf(game, player.id);
  if (m && !m.done && m.secretCode === card.code) {
    finishMission(player, m, POINTS.side);
    parts.push(`Zoekopdracht gelukt: ${POINTS.side} punten.`);
  }
  const first = !player.secretsSeen.includes(card.code);
  if (first) {
    player.secretsSeen.push(card.code);
    if (card.content === "picklock") {
      player.picklocks++;
      parts.push("Je vindt een loper. Daarmee breek je in op één account zonder de vraag te beantwoorden.");
    } else if (giveHint(game, player, ctx)) {
      parts.push("Je vindt een extra hint. Hij staat bij je opdracht.");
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
  const active = phaseOf(game, ctx.now) === "round";
  if (card.kind === "game") return { kind: "game" };
  if (card.kind === "secret") {
    ensureMission(w, game, player, ctx);
    const { text, first } = openSecret(w, game, player, card, ctx);
    return { kind: "secret", found: text, first };
  }

  if (card.kind === "place") {
    ensureMission(w, game, player, ctx);
    return placeView(w, game, player, card, ctx, card.enabled ? visit(w, game, player, code, ctx, card.action) : []);
  }

  if (card.kind === "vault") {
    if (openPlaces(w).length > 0) {
      ensureMission(w, game, player, ctx);
      visit(w, game, player, VAULT, ctx);
    }
    return vaultView(w, game, player, active);
  }

  const ownerId = game.owners[code];
  if (!ownerId) return { kind: "unclaimed", number: card.number, alreadyHasOne: owns(w, game, player.id, "pass") };
  if (ownerId === player.id) return { kind: "ownPass" };
  const owner = byId(game, ownerId);
  const m = missionOf(game, player.id);
  if (active && m?.type === "toast" && !m.done) return toast(player, m, owner, ctx);
  return { kind: "pass", owner: owner.name, active, blockedUntil: future(player.passTries[ownerId]?.until, ctx) };
}

/** Proost: drie verschillende passen binnen twee minuten */
function toast(player: Player, m: Mission, owner: Player, ctx: Ctx): CardView {
  m.toasts![owner.id] = ctx.now;
  const count = Object.values(m.toasts!).filter((at) => ctx.now - at < TOAST_WINDOW).length;
  if (count >= TOAST_SIZE) finishMission(player, m, POINTS.side);
  return { kind: "toast", owner: owner.name, left: Math.max(0, TOAST_SIZE - count), points: POINTS.side };
}

function vaultView(w: WorldState, game: Game, player: Player, active: boolean): CardView {
    return {
      kind: "vault", active,
      accounts: game.players.filter((p) => p.present && p.id !== player.id)
        .map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
      visitors: visitorsAt(game, player, VAULT),
      trace: openPlaces(w).length > 0 ? visitOf(game, player.id, VAULT)?.trace ?? null : null,
    };
}

const future = (t: number | undefined, ctx: Ctx) => (t && t > ctx.now ? t : null);

/** Wat ziet deze speler als hij in de kluis het account van een ander kiest? */
export function openAccount(w: WorldState, player: Player, code: string, ownerId: string, ctx: Ctx): CardView {
  const game = needGame(w);
  needRound(game, ctx);
  if (cardOf(w, code).kind !== "vault") throw new GameError("Dit is niet de kluis.");
  if (ownerId === player.id) throw new GameError("Dit is je eigen account.");
  const owner = byId(game, ownerId);
  const cracked = player.cracked.includes(key(game.round, ownerId));
  const q = vaultQuestion(game, owner, ctx);
  return {
    kind: "account", id: owner.id, owner: owner.name,
    blockedUntil: future(player.vaultBlocks[ownerId], ctx),
    codename: cracked ? owner.codenames[game.round] ?? null : null,
    question: FACTS[q.fact].question(owner.name),
    options: q.options,
    canPick: player.picklocks > 0,
  };
}

// ---------- locaties ----------

const openPlaces = (w: WorldState) => w.cards.filter((c) => c.kind === "place" && c.enabled);
/** Alles met een bezoekerslijst: de open locaties en de kluis */
const traceable = (w: WorldState): { code: string; name: string }[] => {
  const places = openPlaces(w).map((c) => ({ code: c.code, name: c.name! }));
  return places.length > 0 && w.cards.some((c) => c.kind === "vault") ? [...places, { code: VAULT, name: "De kluis" }] : places;
};
const placeName = (w: WorldState, code: string) => traceable(w).find((c) => c.code === code)?.name ?? "een gesloten locatie";
/** In een kleine groep korter, anders duwt niemand je ooit uit een lijst */
const listSize = (game: Game) =>
  presentCount(game) >= LARGE_GROUP ? 5 : Math.min(3, Math.max(1, presentCount(game) - 1));

/** Bezoeken van deze ronde die een ander kan zien, nieuwste eerst */
const tracesAt = (game: Game, code: string) =>
  game.visits.filter((v) => v.code === code && v.round === game.round && v.trace !== "wiped").sort((a, b) => b.at - a.at);

const traceName = (game: Game, v: Visit) => v.alias ?? byId(game, v.playerId).codenames[game.round] ?? "onbekend";

const visitorsAt = (game: Game, viewer: Player, code: string) =>
  tracesAt(game, code).filter((v) => v.playerId !== viewer.id).slice(0, listSize(game))
    .map((v) => ({ at: v.at, name: traceName(game, v) }));

const inList = (game: Game, playerId: string, code: string) =>
  tracesAt(game, code).slice(0, listSize(game)).some((v) => v.playerId === playerId);

/** Laatste locatie waar iemand onder de eigen codenaam in de lijst kwam */
function lastSeen(w: WorldState, game: Game, playerId: string): string | null {
  const open = new Set(traceable(w).map((c) => c.code));
  return game.visits
    .filter((v) => v.playerId === playerId && v.round === game.round && v.trace === "visible" && open.has(v.code))
    .sort((a, b) => b.at - a.at)[0]?.code ?? null;
}

const visitOf = (game: Game, playerId: string, code: string) =>
  game.visits.find((v) => v.code === code && v.playerId === playerId && v.round === game.round);

/** Legt het bezoek vast. Geeft meldingen terug over wat daardoor gebeurde. */
function visit(w: WorldState, game: Game, player: Player, code: string, ctx: Ctx, action?: PlaceAction): string[] {
  if (phaseOf(game, ctx.now) !== "round") return [];
  const notices: string[] = [];
  let own = visitOf(game, player.id, code);
  if (!own) {
    own = { code, playerId: player.id, round: game.round, at: ctx.now, trace: "visible" };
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
      if (v.code !== code || v.round !== game.round || v.playerId === player.id || ctx.now - v.at >= MEET_WINDOW) continue;
      const pair = `${game.round}:${[player.id, v.playerId].sort().join(":")}`;
      if (game.meets.includes(pair)) continue;
      game.meets.push(pair);
      const other = byId(game, v.playerId);
      player.chips++;
      other.chips++;
      addLog(other, "Je ontmoeting is gelukt. Je krijgt een fiche.", ctx);
      notices.push("Je ontmoeting is gelukt. Jullie krijgen allebei een fiche.");
    }
  }

  const m = missionOf(game, player.id);
  if (m?.type === "regular" && !m.done && m.places!.every((c) => inList(game, player.id, c))) {
    finishMission(player, m, POINTS.side);
    notices.push(`Opdracht gelukt, iedereen kent je hier: ${POINTS.side} punten.`);
  }
  return notices;
}

function placeView(w: WorldState, game: Game, player: Player, card: Card, ctx: Ctx, notices: string[] = []): CardView {
  const action = card.action!;
  const def = PLACES[action];
  const uses = player.used[key(game.round, card.code)] ?? 0;
  const letter = game.letters.filter((l) => l.code === card.code).at(-1);
  const elsewhere = traceable(w).filter((c) => c.code !== card.code);
  return {
    kind: "place", name: card.name!, action, text: def.text, notices,
    active: !!card.enabled && phaseOf(game, ctx.now) === "round",
    visitors: visitorsAt(game, player, card.code),
    trace: visitOf(game, player.id, card.code)?.trace ?? null,
    button: def.button, cost: def.cost,
    usesLeft: def.perRound === null ? null : Math.max(0, def.perRound - uses),
    chipAt: action === "roulette" ? future(player.chipAt, ctx) : null,
    letter: action === "mailbox" && letter ? letter.text : null,
    people: action !== "mailbox" ? [] : game.players.filter((p) => p.present).map((p) => ({ id: p.id, name: p.name })),
    elsewhere: action === "bar" ? elsewhere : [],
    busy: action !== "balcony" ? [] : elsewhere.map((c) => ({
      name: c.name,
      count: tracesAt(game, c.code).filter((v) => ctx.now - v.at < BUSY_WINDOW).length,
    })).sort((a, b) => b.count - a.count),
  };
}

export type PlaceMove =
  | { what: "use" }
  | { what: "wipe" }
  | { what: "collect" }
  | { what: "peek"; place: string }
  | { what: "bet"; color: "rood" | "zwart" }
  | { what: "letter"; sentence: number; about: string };

export function actAtPlace(w: WorldState, player: Player, code: string, move: PlaceMove, ctx: Ctx): { card: CardView; message: string } {
  const game = needGame(w);
  needRound(game, ctx);
  const card = cardOf(w, code);
  const isVault = card.kind === "vault";
  if (!isVault && (card.kind !== "place" || !card.enabled)) throw new GameError("Deze locatie is dicht.");
  const own = visitOf(game, player.id, isVault ? VAULT : code);
  if (!own) throw new GameError("Scan de locatie eerst.");
  const done = (message: string) =>
    ({ card: isVault ? vaultView(w, game, player, true) : placeView(w, game, player, card, ctx), message });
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
  const action = isVault ? null : card.action!;
  const only = (wanted: PlaceAction) => {
    if (action !== wanted) throw new GameError("Dat kan hier niet.");
  };
  const checkUse = () => {
    const limit = action && PLACES[action].perRound;
    if (limit && (player.used[key(game.round, code)] ?? 0) >= limit) throw new GameError("Dat kan deze ronde niet meer.");
  };
  const countUse = () => { player.used[key(game.round, code)] = (player.used[key(game.round, code)] ?? 0) + 1; };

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
      const sentence = LETTERS[move.sentence];
      if (!sentence) throw new GameError("Kies een zin.");
      const text = sentence.replace("{n}", () => byId(game, move.about).name);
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
          const note = giveHint(game, player, ctx) ? "De barman kent je opdracht. Er staat een extra hint bij." : giveFact(game, player, ctx);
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
export function claimWord(w: WorldState, player: Player, ctx: Ctx): string {
  const game = needGame(w);
  needRound(game, ctx);
  const m = missionOf(game, player.id);
  if (m?.type !== "word" || m.done) throw new GameError("Je hebt nu geen wachtwoord.");
  m.claimed = true;
  return `${byId(game, m.targetId!).name} moet het nog bevestigen. Vraag even of diegene de spelpagina opent.`;
}

const wordsToConfirm = (game: Game, player: Player) =>
  game.missions.filter((m) => m.type === "word" && m.claimed && !m.done && m.targetId === player.id);

export function confirmWord(w: WorldState, player: Player, hunterId: string, yes: boolean, ctx: Ctx): string {
  const game = needGame(w);
  if (phaseOf(game, ctx.now) === "finished") throw new GameError("Dit spel is afgelopen.");
  const m = wordsToConfirm(game, player).find((x) => x.playerId === hunterId);
  if (!m) throw new GameError("Hier valt niets meer te bevestigen.");
  const hunter = byId(game, hunterId);
  if (yes) {
    finishMission(hunter, m, POINTS.side);
    addLog(hunter, `${player.name} heeft het wachtwoord bevestigd: ${POINTS.side} punten.`, ctx);
    return `Betrapt! ${hunter.name} krijgt ${POINTS.side} punten.`;
  }
  m.claimed = false;
  addLog(hunter, `${player.name} zegt dat het wachtwoord niet gevallen is.`, ctx);
  return "Goed opgelet. De opdracht gaat door.";
}

/** Schaduwopdracht: waar was je doelwit het laatst? */
export function answerShadow(w: WorldState, player: Player, code: string, ctx: Ctx): string {
  const game = needGame(w);
  needRound(game, ctx);
  const m = missionOf(game, player.id);
  if (m?.type !== "shadow" || m.done) throw new GameError("Je volgt nu niemand.");
  if ((m.blockedUntil ?? 0) > ctx.now) throw new GameError("Wacht even voordat je weer antwoordt.");
  if (lastSeen(w, game, m.targetId!) !== code) {
    m.blockedUntil = ctx.now + SHADOW_BLOCK;
    return "Nee, daar was je doelwit niet het laatst. Over vijf minuten mag je weer antwoorden.";
  }
  finishMission(player, m, POINTS.side);
  addLog(byId(game, m.targetId!), "Je bent geschaduwd. Iemand wist precies waar je was.", ctx);
  return `Klopt! ${POINTS.side} punten.`;
}

// ---------- weergaven ----------

function missionView(w: WorldState, game: Game, m: Mission, ctx: Ctx): MissionView {
  const view: MissionView = {
    type: m.type, done: m.done, points: m.points, facts: [], hints: [],
    rivalWasFirst: false, canReportGone: false, nextHintAt: null,
  };
  if (m.type !== "contact" && m.type !== "intercept") view.canReportGone = !m.done && !m.reportedGone;
  if (m.type === "search") {
    view.place = w.cards.find((c) => c.code === m.secretCode)?.place ?? "Deze kaart is uit het spel gehaald.";
    return view;
  }
  if (m.type === "regular") {
    view.places = m.places!.map((code) => ({ code, name: placeName(w, code), ok: m.done || inList(game, m.playerId, code) }));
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
  const codename = contact.codenames[m.round] ?? "";
  const level = hintLevel(game, m, ctx);
  const hintAt = m.assignedAt + game.hintMinutes * MINUTE;
  view.rivalWasFirst = !m.done && !!game.deliveries[key(m.round, contact.id)];
  view.canReportGone = !m.done && !m.reportedGone;
  view.nextHintAt = !m.done && ctx.now < hintAt && hintAt < game.roundEndsAt ? hintAt : null;

  if (m.type === "contact") {
    view.codename = codename;
    view.facts.push(factView(contact, factFor(contact, m.round, 1)));
    if (level >= 1) view.facts.push(factView(contact, factFor(contact, m.round, 2)));
    let names = m.candidates;
    if (level >= 2) {
      const drop = names.find((id) => id !== contact.id);
      if (names.length > 2) names = names.filter((id) => id !== drop);
    }
    view.candidates = names.map((id) => byId(game, id).name);
  } else {
    view.contactName = contact.name;
    if (level >= 1) {
      const start = CODENAME_FIRST.find((f) => codename.startsWith(f)) ?? codename.slice(0, 3);
      view.hints.push(`De codenaam begint met “${start}”.`);
    }
    if (level >= 2) view.facts.push(factView(contact, factFor(contact, m.round, 0)));
  }
  return view;
}

export function meView(w: WorldState, player: Player, ctx: Ctx): MeView {
  const game = needGame(w);
  ensureMission(w, game, player, ctx);
  const phase = phaseOf(game, ctx.now);
  const mission = missionOf(game, player.id);
  const ranked = [...game.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return {
    now: ctx.now, phase, round: game.round, roundEndsAt: game.roundEndsAt,
    name: player.name, present: player.present, score: player.score, recovery: player.recovery,
    codename: phase === "round" ? player.codenames[game.round] ?? null : null,
    cover: FACT_KEYS.map((f) => factView(player, f)),
    hasPass: owns(w, game, player.id, "pass"),
    picklocks: player.picklocks,
    disguises: player.disguises,
    confirm: phase === "finished" ? [] : wordsToConfirm(game, player)
      .map((m) => ({ id: m.playerId, name: byId(game, m.playerId).name, word: m.word! })),
    chips: openPlaces(w).length > 0 ? player.chips : null,
    mission: phase === "round" && mission ? missionView(w, game, mission, ctx) : null,
    known: phase !== "round" ? [] : game.players
      .filter((p) => player.cracked.includes(key(game.round, p.id)))
      .map((p) => ({ name: p.name, codename: p.codenames[game.round]! })),
    pings: game.pings.filter((p) => p.sent).sort((a, b) => b.at - a.at).slice(0, 5).map(({ id, at, text }) => ({ id, at, text })),
    notes: player.notes,
    log: player.log,
    standings: ranked.map((p) => ({ name: p.name, score: p.score, present: p.present })),
    results: phase !== "finished" ? null : ranked.map((p) => ({
      name: p.name, score: p.score, codenames: Object.values(p.codenames), cover: FACT_KEYS.map((f) => p.cover[f]),
    })),
  };
}

// ---------- beheer ----------

function addCard(w: WorldState, kind: CardKind, ctx: Ctx) {
  if (w.cards.length >= MAX_CARDS) throw new GameError("Er zijn al 200 kaartjes.");
  const same = w.cards.filter((c) => c.kind === kind);
  const number = Math.max(0, ...same.map((c) => c.number)) + 1;
  w.cards.push({
    code: randomCode(12, ctx), kind, number, written: false, place: "",
    content: kind === "secret" && number % 2 === 0 ? "picklock" : "hint",
  });
}

const inOpenMission = (w: WorldState, code: string) => !!w.game && !w.game.finished
  && w.game.missions.some((m) => !m.done && m.round === w.game!.round && (m.secretCode === code || m.places?.includes(code)));

function checkPlace(rawName: string, action: string): { name: string; action: PlaceAction } {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 30) throw new GameError("Geef de locatie een naam van 1 tot 30 tekens.");
  const known = PLACE_ACTIONS.find((a) => a === action);
  if (!known) throw new GameError("Kies wat je op de locatie kunt doen.");
  return { name, action: known };
}

export const admin = {
  /** Vult aan tot er genoeg kaartjes zijn; bestaande kaartjes blijven geldig. */
  createSet(w: WorldState, players: number, ctx: Ctx) {
    if (!Number.isInteger(players) || players < 2 || players > MAX_PLAYERS)
      throw new GameError(`Kies 2 tot ${MAX_PLAYERS} spelers.`);
    const want: Record<CardKind, number> = {
      game: 1, pass: players, vault: Math.ceil(players / 20), secret: Math.max(2, Math.round(players / 5)), place: 0,
    };
    for (const kind of Object.keys(want) as CardKind[])
      while (w.cards.filter((c) => c.kind === kind).length < want[kind]) addCard(w, kind, ctx);
  },
  addCard,
  /** Zonder tijdstip gaat het bericht meteen weg */
  addPing(w: WorldState, rawText: string, at: number | null, ctx: Ctx) {
    const game = needGame(w);
    const text = rawText.trim();
    if (text.length < 1 || text.length > 300) throw new GameError("Schrijf een bericht van 1 tot 300 tekens.");
    if (at !== null && !(at > ctx.now && at < ctx.now + 365 * 24 * 60 * MINUTE)) throw new GameError("Kies een tijdstip in de toekomst.");
    if (game.pings.filter((p) => !p.sent).length >= MAX_PINGS) throw new GameError(`Er staan al ${MAX_PINGS} berichten klaar.`);
    game.pings.push({ id: randomCode(8, ctx), at: at ?? ctx.now, text, sent: false, queue: [], reached: 0, failed: 0 });
    const done = game.pings.filter((p) => p.sent && p.queue.length === 0);
    if (done.length > MAX_PINGS) game.pings.splice(game.pings.indexOf(done[0]!), 1);
    releasePings(w, ctx.now);
  },
  deletePing(w: WorldState, id: string) {
    const game = needGame(w);
    const ping = game.pings.find((p) => p.id === id);
    if (!ping || ping.sent) throw new GameError("Dit bericht is al verstuurd.");
    game.pings.splice(game.pings.indexOf(ping), 1);
  },
  /** Zet klaar wat er van de acht locaties nog ontbreekt */
  addPlaces(w: WorldState, ctx: Ctx) {
    for (const action of PLACE_ACTIONS)
      if (!w.cards.some((c) => c.kind === "place" && c.action === action)) admin.addPlace(w, PLACES[action].name, action, ctx);
  },
  addPlace(w: WorldState, name: string, action: string, ctx: Ctx) {
    const checked = checkPlace(name, action);
    addCard(w, "place", ctx);
    Object.assign(w.cards.at(-1)!, checked, { enabled: true });
  },
  setPlace(w: WorldState, code: string, name: string, action: string, enabled: boolean) {
    const card = cardOf(w, code);
    if (card.kind !== "place") throw new GameError("Dit is geen locatie.");
    if (!enabled && inOpenMission(w, code)) throw new GameError("Iemand heeft deze locatie nu nodig voor een opdracht. Probeer het na de ronde.");
    Object.assign(card, checkPlace(name, action), { enabled });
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
  setSecret(w: WorldState, code: string, place: string, content: string) {
    const card = cardOf(w, code);
    if (card.kind !== "secret") throw new GameError("Dit is geen geheime kaart.");
    if (content !== "hint" && content !== "picklock") throw new GameError("Onbekende inhoud.");
    card.place = place.trim().slice(0, 120);
    card.content = content;
  },
  newGame(w: WorldState, roundMinutes: number, hintMinutes: number, ctx: Ctx) {
    const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= 240;
    if (!ok(roundMinutes) || !ok(hintMinutes)) throw new GameError("Vul hele minuten in, van 1 tot 240.");
    w.game = {
      id: randomCode(8, ctx), roundMinutes, hintMinutes, round: 0, roundEndsAt: 0, finished: false,
      players: [], missions: [], deliveries: {}, vaultOptions: {}, owners: {}, visits: [], letters: [], meets: [],
      // Wat je voor vanavond hebt klaargezet, blijft staan
      pings: w.game?.pings.filter((p) => !p.sent) ?? [], push: {},
    };
  },
  startRound(w: WorldState, expectedRound: number, ctx: Ctx) {
    const game = needGame(w);
    if (phaseOf(game, ctx.now) === "finished") throw new GameError("Dit spel is afgelopen.");
    // Dubbel tikken mag geen ronde overslaan
    if (expectedRound !== game.round + 1) throw new GameError("Deze ronde is al gestart.");
    if (expectedRound > TOTAL_ROUNDS) throw new GameError("Alle rondes zijn geweest.");
    if (presentCount(game) < 2) throw new GameError("Er zijn minstens 2 spelers nodig.");
    game.round = expectedRound;
    game.roundEndsAt = ctx.now + game.roundMinutes * MINUTE;
    for (const p of game.players) p.codenames[game.round] = newCodename(game, ctx);
  },
  finish(w: WorldState) {
    needGame(w).finished = true;
  },
  setPresent(w: WorldState, id: string, present: boolean, ctx: Ctx) {
    setPresent(w, byId(needGame(w), id), present, ctx);
  },
  /** Meldt een speler af en maakt de pas vrij voor een ander */
  releaseCards(w: WorldState, id: string, ctx: Ctx) {
    const game = needGame(w);
    const player = byId(game, id);
    setPresent(w, player, false, ctx);
    for (const [code, owner] of Object.entries(game.owners)) if (owner === id) delete game.owners[code];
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
  setKnowsPlaces(w: WorldState, id: string, value: boolean) {
    byId(needGame(w), id).knowsPlaces = value;
  },
  /** Bewust zonder codenamen en opdrachten, zodat de beheerder zelf kan meespelen */
  view(w: WorldState, ctx: Ctx): AdminView {
    const g = w.game;
    return {
      now: ctx.now,
      testers: g?.players.filter((p) => p.test).map((p) => ({ name: p.name, token: p.token })) ?? [],
      cards: w.cards.map((c) => ({
        // Kluiskaarten uit een eerdere versie konden een eigenaar hebben; die telt niet meer
        ...c, owner: c.kind === "pass" && g?.owners[c.code] ? byId(g, g.owners[c.code]!).name : null,
      })),
      game: g && {
        phase: phaseOf(g, ctx.now), round: g.round, roundEndsAt: g.roundEndsAt,
        roundMinutes: g.roundMinutes, hintMinutes: g.hintMinutes,
        pings: g.pings.map(({ queue, ...p }) => ({ ...p, waiting: queue.length })).sort((a, b) => a.at - b.at),
        players: g.players.map((p) => ({
          id: p.id, name: p.name, present: p.present, score: p.score, recovery: p.recovery,
          reachable: Object.values(g.push).some((s) => s.playerId === p.id),
          hasPass: owns(w, g, p.id, "pass"), knowsPlaces: p.knowsPlaces,
        })),
      },
    };
  },
};
