// Alle spelregels. Geen netwerk, opslag of klok: tijd en toeval komen binnen via Ctx,
// zodat elke regel te testen is.
import { CODENAME_FIRST, CODENAME_LAST, FACT_KEYS, FACTS, type FactKey } from "./content";
import type { AdminView, CardView, MeView, MissionView } from "./views";

export type CardKind = "game" | "pass" | "vault" | "secret";
export type SecretContent = "hint" | "picklock";
export type MissionType = "contact" | "intercept" | "search";
export type Phase = "lobby" | "round" | "break" | "finished";

export const TOTAL_ROUNDS = 3;
const MINUTE = 60_000;
const VAULT_BLOCK = 15 * MINUTE;
const PASS_BLOCK = 5 * MINUTE;
const PASS_TRIES = 3;
const MAX_PLAYERS = 60;
const MAX_CARDS = 200;
const TESTERS = ["Test Anna", "Test Bram", "Test Chris", "Test Dewi"];
const POINTS = { first: 3, late: 1, contact: 1, search: 2, vaultAlarm: 1 };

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
}

export interface WorldState {
  cards: Card[];
  game: Game | null;
}

/** Fout met een tekst die de speler mag zien */
export class GameError extends Error {}

export const emptyWorld = (): WorldState => ({ cards: [], game: null });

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
  const hunters = openMissionsOn(game, player.id);
  const hunterIds = hunters.map((m) => m.playerId);
  const shared = eligibleContacts(w, game, [...hunterIds, player.id]);
  const next = shared.length > 0 ? bestContact(game, shared, ctx) : null;
  for (const m of hunters) {
    moveMission(w, game, m, next, ctx);
    addLog(byId(game, m.playerId), "Je contact is vertrokken. Je opdracht is aangepast.", ctx);
  }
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
  const size = game.players.filter((p) => p.present).length >= 12 ? 5 : 3;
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

function setContact(game: Game, m: Mission, contact: Player, ctx: Ctx) {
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
  // 2. Een nieuw contact, zolang er minder zijn dan de helft van de spelers
  const contacts = new Set(active.map((m) => m.contactId)).size;
  const present = game.players.filter((p) => p.present).length;
  const fresh = here.filter(isFree);
  // 3. Anders zoeken, en als dat niet kan toch een contact
  const secret = searchCard(w, game, player, ctx);

  let mission: Mission;
  if (halfOpen.length > 0) {
    const slot = pick(halfOpen, ctx);
    mission = newMission(game, player, slot.type, ctx);
    setContact(game, mission, slot.p, ctx);
  } else if (fresh.length > 0 && contacts < Math.floor(present / 2)) {
    mission = newMission(game, player, ctx.rand() < 0.5 ? "contact" : "intercept", ctx);
    setContact(game, mission, bestContact(game, fresh, ctx), ctx);
  } else if (secret && (!player.knowsPlaces || here.length === 0)) {
    mission = newMission(game, player, "search", ctx);
    mission.secretCode = secret.code;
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
  const secret = searchCard(w, game, hunter, ctx);
  if (secret) {
    Object.assign(m, { type: "search", contactId: null, candidates: [], secretCode: secret.code });
  } else {
    // Niets mogelijk: haal de opdracht weg, dan komt er een nieuwe zodra het kan
    game.missions.splice(game.missions.indexOf(m), 1);
  }
}

export function reportGone(w: WorldState, player: Player, ctx: Ctx): string {
  const game = needGame(w);
  needRound(game, ctx);
  const m = missionOf(game, player.id);
  if (!m || m.done || !m.contactId) throw new GameError("Je hebt nu geen contact.");
  if (m.reportedGone) throw new GameError("Dit kan maar één keer per opdracht.");
  if (eligibleContacts(w, game, [player.id, m.contactId]).length === 0 && !searchCard(w, game, player, ctx))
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
  m.done = true;
  m.points = first ? POINTS.first : POINTS.late;
  player.score += m.points;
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

/** Geeft tekst over de vondst; doet per speler maar één keer iets. */
function openSecret(w: WorldState, game: Game, player: Player, card: Card, ctx: Ctx): { text: string; first: boolean } {
  needRound(game, ctx);
  const parts: string[] = [];
  const m = missionOf(game, player.id);
  if (m && !m.done && m.secretCode === card.code) {
    m.done = true;
    m.points = POINTS.search;
    player.score += POINTS.search;
    parts.push(`Zoekopdracht gelukt: ${POINTS.search} punten.`);
  }
  const first = !player.secretsSeen.includes(card.code);
  if (first) {
    player.secretsSeen.push(card.code);
    if (card.content === "picklock") {
      player.picklocks++;
      parts.push("Je vindt een loper. Daarmee breek je in op één account zonder de vraag te beantwoorden.");
    } else if (m && !m.done && m.contactId) {
      m.bonusHints++;
      parts.push("Je vindt een extra hint. Hij staat bij je opdracht.");
    } else {
      const others = game.players.filter((p) => p.id !== player.id && p.present);
      if (others.length > 0) {
        const other = pick(others, ctx);
        const fact = factView(other, pick(FACT_KEYS, ctx));
        const note = `${other.name}: ${fact.label.toLowerCase()} is ${fact.value}.`;
        player.notes.unshift(note);
        parts.push(`Je vindt een geheim dossier. ${note}`);
      } else parts.push("Het dossier is leeg.");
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

  if (card.kind === "vault")
    return {
      kind: "vault", active,
      accounts: game.players.filter((p) => p.present && p.id !== player.id)
        .map((p) => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    };

  const ownerId = game.owners[code];
  if (!ownerId) return { kind: "unclaimed", number: card.number, alreadyHasOne: owns(w, game, player.id, "pass") };
  if (ownerId === player.id) return { kind: "ownPass" };
  return { kind: "pass", owner: byId(game, ownerId).name, active, blockedUntil: future(player.passTries[ownerId]?.until, ctx) };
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

// ---------- weergaven ----------

function missionView(w: WorldState, game: Game, m: Mission, ctx: Ctx): MissionView {
  const view: MissionView = {
    type: m.type, done: m.done, points: m.points, facts: [], hints: [],
    rivalWasFirst: false, canReportGone: false, nextHintAt: null,
  };
  if (m.type === "search") {
    view.place = w.cards.find((c) => c.code === m.secretCode)?.place ?? "Deze kaart is uit het spel gehaald.";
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
    mission: phase === "round" && mission ? missionView(w, game, mission, ctx) : null,
    known: phase !== "round" ? [] : game.players
      .filter((p) => player.cracked.includes(key(game.round, p.id)))
      .map((p) => ({ name: p.name, codename: p.codenames[game.round]! })),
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

export const admin = {
  /** Vult aan tot er genoeg kaartjes zijn; bestaande kaartjes blijven geldig. */
  createSet(w: WorldState, players: number, ctx: Ctx) {
    if (!Number.isInteger(players) || players < 2 || players > MAX_PLAYERS)
      throw new GameError(`Kies 2 tot ${MAX_PLAYERS} spelers.`);
    const want: Record<CardKind, number> = {
      game: 1, pass: players, vault: Math.ceil(players / 20), secret: Math.max(2, Math.round(players / 5)),
    };
    for (const kind of Object.keys(want) as CardKind[])
      while (w.cards.filter((c) => c.kind === kind).length < want[kind]) addCard(w, kind, ctx);
  },
  addCard,
  deleteCard(w: WorldState, code: string) {
    const card = cardOf(w, code);
    const inUse = (card.kind === "pass" && w.game?.owners[code]) || w.game?.missions.some((m) => m.secretCode === code && !m.done && m.round === w.game!.round);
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
      players: [], missions: [], deliveries: {}, vaultOptions: {}, owners: {},
    };
  },
  startRound(w: WorldState, expectedRound: number, ctx: Ctx) {
    const game = needGame(w);
    if (phaseOf(game, ctx.now) === "finished") throw new GameError("Dit spel is afgelopen.");
    // Dubbel tikken mag geen ronde overslaan
    if (expectedRound !== game.round + 1) throw new GameError("Deze ronde is al gestart.");
    if (expectedRound > TOTAL_ROUNDS) throw new GameError("Alle rondes zijn geweest.");
    if (game.players.filter((p) => p.present).length < 2) throw new GameError("Er zijn minstens 2 spelers nodig.");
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
  addTesters(w: WorldState, ctx: Ctx) {
    needGame(w);
    const gameCard = w.cards.find((c) => c.kind === "game");
    if (!gameCard) throw new GameError("Maak eerst een set kaartjes.");
    for (const name of TESTERS) {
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
        players: g.players.map((p) => ({
          id: p.id, name: p.name, present: p.present, score: p.score, recovery: p.recovery,
          hasPass: owns(w, g, p.id, "pass"), knowsPlaces: p.knowsPlaces,
        })),
      },
    };
  },
};
