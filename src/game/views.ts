// Wat de server naar de telefoon stuurt. Bevat alleen wat die speler mag weten.
import type { PlaceAction, TextKey } from "./content";
import type { GameEvent, RunStep, StepKind } from "./events";
import type { CardKind, MissionType, PingKind, SecretContent } from "./engine";

/** waiting: op een ander of op de klok. late: alleen bij opdrachten uit events, want die hebben een eindtijd. */
export type MissionStatus = "new" | "busy" | "waiting" | "late" | "done" | "dropped";

export interface MissionView {
  id: string;
  type: MissionType;
  status: MissionStatus;
  from: string | null;
  /** Alleen bij contact leggen */
  codename?: string;
  candidates?: string[];
  /** Alleen bij onderscheppen */
  contactName?: string;
  /** Waar de kluisjes zijn */
  breakInAt?: string;
  facts: { label: string; value: string }[];
  hints: string[];
  /** Alleen bij zoeken */
  place?: string;
  /** Bij stamgast de drie locaties, bij schaduw alle locaties om uit te kiezen */
  places?: { code: string; name: string; ok: boolean }[];
  blockedUntil?: number | null;
  /** Wachtwoord: het woord. Proost: de held */
  word?: string;
  claimed?: boolean;
  canReportGone: boolean;
  nextHintAt: number | null;
}

/** Een opdracht uit een event */
export interface TaskView {
  id: string;
  kind: "go" | "watch";
  status: MissionStatus;
  text: string;
  place: string;
  from: string;
  until: number;
  /** Bij opletten: de tijd is om, nu nog doorgeven wie je zag */
  over: boolean;
  people: { id: string; name: string }[];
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
  cover: { label: string; value: string }[];
  hasPass: boolean;
  picklocks: number;
  disguises: number;
  /** Wie wil weten of je zijn wachtwoord hebt gezegd */
  confirm: { id: string; name: string; word: string }[];
  /** null als er geen locaties zijn */
  chips: number | null;
  /** Opdrachten uit events, met een tijdslimiet */
  tasks: TaskView[];
  /** Openstaande missies, nieuwste eerst */
  missions: MissionView[];
  /** Weggegooid, nieuwste eerst */
  dropped: MissionView[];
  finished: { type: MissionType; note: string | null }[];
  known: { name: string; codename: string }[];
  /** Berichten aan iedereen, nieuwste eerst */
  pings: { id: string; at: number; text: string; from: string | null }[];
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
  | { kind: "pass"; owner: string; met: boolean; blockedUntil: number | null; toast: string | null }
  | {
      kind: "locker"; id: string; owner: string; blockedUntil: number | null;
      codename: string | null; question: string; options: string[]; canPick: boolean;
    }
  | { kind: "toast"; owner: string; left: number }
  | {
      kind: "place"; name: string; action: PlaceAction; text: string; sentences: string[]; notices: string[]; active: boolean;
      visitors: Visitor[];
      trace: Trace | null;
      button: string | null; cost: number; againAt: number | null; chipAt: number | null;
      letter: string | null;
      people: { id: string; name: string }[];
      /** Van wie er kluisjes zijn */
      lockers: { id: string; name: string }[];
      /** Berichtjes in het gastenboek, nieuwste eerst */
      book: { at: number; name: string; text: string }[];
      elsewhere: { code: string; name: string }[];
      busy: { name: string; count: number }[];
    }
  | { kind: "secret"; story: string | null; found: string; first: boolean };

export interface PlayerResponse {
  me: MeView | null;
  card: CardView | null;
  message: string | null;
  /** Openbare sleutel waarmee de browser zich voor meldingen aanmeldt */
  pushKey: string;
  texts: { sender: string; title: string; intro: string; quiet: string; talk: string[]; end: string };
  /** Alleen direct na aanmelden of herstellen */
  token?: string;
}

export interface AdminView {
  now: number;
  texts: Record<TextKey, string>;
  events: (GameEvent & { players: number })[];
  /** Laatst gestarte events, nieuwste eerst */
  runs: { id: string; name: string; startedAt: number; running: boolean; steps: { kind: StepKind; state: RunStep["state"] }[] }[];
  /** Alleen van testspelers krijgt de beheerder een sleutel */
  testers: { name: string; token: string }[];
  cards: {
    code: string; kind: CardKind; number: number; written: boolean;
    place: string; content: SecretContent; name?: string; action?: PlaceAction; enabled?: boolean; story?: string; owner: string | null;
  }[];
  game: null | {
    talk: boolean; wave: number; hintMinutes: number;
    pings: { id: string; kind: PingKind; repeat: { minutes: number; left: number } | null; at: number; text: string; sent: boolean; reached: number; failed: number; waiting: number }[];
    players: {
      id: string; name: string; present: boolean; recovery: string;
      reachable: boolean; hasPass: boolean; knowsPlaces: boolean;
    }[];
  };
}
