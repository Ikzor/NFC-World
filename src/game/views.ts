// Wat de server naar de telefoon stuurt. Bevat alleen wat die speler mag weten.
import type { Offer, TextKey } from "./content";
import type { FixedId, GameEvent, Starter, Story, Team } from "./starts";
import type { Item, Line, Problem, QuestState, Spot } from "./lines";
import type { CardKind, PingKind, SecretContent } from "./engine";

/** waiting: een ander is aan zet. late: de tijd is bijna om. closed: vervallen, want een ander was eerder. */
export type QuestStatus = "new" | "busy" | "waiting" | "late" | "done" | "failed" | "dropped" | "closed";

export type AskView =
  | { kind: "read" }
  /** spot: waar je scant, als dat geen geheim is. own: laat je eigen ID-kaart scannen. */
  | { kind: "scan"; spot: string | null; own: boolean }
  | { kind: "choice"; question: string; options: { id: string; text: string }[] }
  | { kind: "typed"; question: string; digits: boolean }
  | { kind: "who"; question: string; people: { id: string; name: string }[] };

export interface QuestView {
  id: string;
  title: string;
  text: string;
  from: string;
  status: QuestStatus;
  at: number;
  until: number | null;
  /** Grote klok bovenin beeld */
  clock: boolean;
  ask: AskView;
  /** Pogingen over; null is onbeperkt */
  left: number | null;
  needs: { name: string; ok: boolean }[];
}

export interface MeView {
  /** Tijd om na te praten */
  talk: boolean;
  name: string;
  present: boolean;
  recovery: string;
  /** Meldingen staan aan, op welke telefoon of in welke browser dan ook */
  reachable: boolean;
  codename: string;
  team: { name: string; text: string } | null;
  cover: { label: string; value: string }[];
  hasPass: boolean;
  /** Lopers en vermommingen horen hier ook bij. count: hoeveel je er hebt. */
  items: { name: string; text: string; icon: string; use: string; count: number }[];
  /** null als er geen locaties zijn */
  chips: number | null;
  /** Openstaande opdrachten, nieuwste eerst */
  quests: QuestView[];
  /** Klaar, mislukt, weggegooid of vervallen; laatste eerst */
  past: QuestView[];
  known: { name: string; codename: string }[];
  /** Berichten aan iedereen en briefjes aan jou, nieuwste eerst */
  messages: { at: number; text: string; from: string | null }[];
  notes: string[];
  log: { at: number; text: string }[];
  guests: string[];
}

export type Trace = "visible" | "wiped" | "disguised";
/** Codenaam zoals een ander die ziet; kan vals zijn */
export interface Visitor { at: number; name: string }

export type CardView =
  | { kind: "game" }
  | { kind: "unclaimed"; number: number; alreadyHasOne: boolean }
  | { kind: "ownPass" }
  /** De uitlogkaart */
  | { kind: "door"; present: boolean }
  | { kind: "pass"; owner: string; met: boolean; blockedUntil: number | null; notices: string[] }
  | { kind: "prop"; name: string; story: string | null; notices: string[] }
  | {
      kind: "locker"; id: string; owner: string; blockedUntil: number | null;
      codename: string | null; question: string; options: string[]; canPick: boolean;
    }
  | {
      kind: "place"; name: string; text: string; notices: string[]; active: boolean;
      visitors: Visitor[];
      trace: Trace | null;
      /** gone: dit kon maar één keer */
      offers: { id: string; label: string; cost: number; againAt: number | null; gone: boolean }[];
      /** Wat null is, kan hier niet */
      gamble: { againAt: number | null } | null;
      /** Van wie er kluisjes zijn */
      lockers: { id: string; name: string }[] | null;
      /** Berichtjes in het gastenboek, nieuwste eerst */
      book: { at: number; name: string; text: string }[] | null;
      peek: { cost: number; places: { code: string; name: string }[] } | null;
      busy: { name: string; count: number }[] | null;
    }
  | { kind: "secret"; story: string | null; found: string; first: boolean; notices: string[] };

export interface PlayerResponse {
  me: MeView | null;
  card: CardView | null;
  message: string | null;
  /** Openbare sleutel waarmee de browser zich voor meldingen aanmeldt */
  pushKey: string;
  texts: { sender: string; title: string; intro: string; quiet: string; };
  /** Alleen direct na aanmelden of herstellen */
  token?: string;
}

export interface AdminView {
  now: number;
  texts: Record<TextKey, string>;
  /** Om de zoveel minuten een nieuwe lijn; 0 is uit */
  every: number;
  items: Item[];
  /** now: het kaartje dat er nu bij hoort. used: in welke lijnen, en in hoeveel opdrachten. */
  spots: (Spot & { now: string | null; used: { line: string; name: string; count: number }[] })[];
  teams: Team[];
  stories: Story[];
  /** at: wanneer hij vanzelf komt */
  happenings: (GameEvent & { happenedAt: number | null; at: number | null })[];
  fixed: Record<FixedId, Offer[]>;
  /** by: wat deze lijn start */
  lines: (Line & { by: Starter[]; problems: Problem[]; players: number; played: number })[];
  /** Lopende lijnen eerst, dan de laatst afgelopen */
  runs: {
    id: string; name: string; startedAt: number; test: boolean; running: boolean;
    people: { role: string; name: string }[];
    /** options: uitkomsten om uit te kiezen bij ingrijpen; leeg als er maar één is */
    quests: { id: string; title: string; player: string; state: QuestState; at: number; until: number | null; options: { id: string; text: string }[] }[];
  }[];
  cards: {
    code: string; kind: CardKind; number: number; written: boolean;
    place: string; content: SecretContent; item?: string; name?: string; enabled?: boolean; offers?: Offer[]; story?: string; owner: string | null;
  }[];
  game: null | {
    talk: boolean; nextRound: number | null;
    pings: { id: string; kind: PingKind; repeat: { minutes: number; left: number } | null; at: number; text: string; sent: boolean; reached: number; failed: number; waiting: number }[];
    players: {
      id: string; name: string; present: boolean; recovery: string;
      reachable: boolean; hasPass: boolean; test: boolean; codename: string; items: string[]; open: number; team: string | null; finished: string[]; began: string[];
    }[];
  };
}
