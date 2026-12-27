// Wat de server naar de telefoon stuurt. Bevat alleen wat die speler mag weten.
import type { PlaceAction } from "./content";
import type { CardKind, MissionType, Phase, SecretContent } from "./engine";

export interface MissionView {
  type: MissionType;
  done: boolean;
  points: number;
  /** Alleen bij contact leggen */
  codename?: string;
  candidates?: string[];
  /** Alleen bij onderscheppen */
  contactName?: string;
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
  rivalWasFirst: boolean;
  canReportGone: boolean;
  nextHintAt: number | null;
}

export interface MeView {
  now: number;
  phase: Phase;
  round: number;
  roundEndsAt: number;
  name: string;
  present: boolean;
  score: number;
  recovery: string;
  codename: string | null;
  cover: { label: string; value: string }[];
  hasPass: boolean;
  picklocks: number;
  disguises: number;
  /** Wie wil weten of je zijn wachtwoord hebt gezegd */
  confirm: { id: string; name: string; word: string }[];
  /** null als er geen locaties zijn */
  chips: number | null;
  mission: MissionView | null;
  known: { name: string; codename: string }[];
  /** Berichten aan iedereen, nieuwste eerst */
  pings: { id: string; at: number; text: string }[];
  notes: string[];
  log: { at: number; text: string }[];
  standings: { name: string; score: number; present: boolean }[];
  results: { name: string; score: number; codenames: string[]; cover: string[] }[] | null;
}

export type Trace = "visible" | "wiped" | "disguised";
/** Codenaam zoals een ander die ziet; kan vals zijn */
export interface Visitor { at: number; name: string }

export type CardView =
  | { kind: "game" }
  | { kind: "unclaimed"; number: number; alreadyHasOne: boolean }
  | { kind: "ownPass" }
  | { kind: "pass"; owner: string; active: boolean; blockedUntil: number | null }
  | {
      kind: "account"; id: string; owner: string; blockedUntil: number | null;
      codename: string | null; question: string; options: string[]; canPick: boolean;
    }
  | { kind: "vault"; active: boolean; accounts: { id: string; name: string }[]; visitors: Visitor[]; trace: Trace | null }
  | { kind: "toast"; owner: string; left: number; points: number }
  | {
      kind: "place"; name: string; action: PlaceAction; text: string; notices: string[]; active: boolean;
      visitors: Visitor[];
      trace: Trace | null;
      button: string | null; cost: number; usesLeft: number | null; chipAt: number | null;
      letter: string | null;
      people: { id: string; name: string }[];
      elsewhere: { code: string; name: string }[];
      busy: { name: string; count: number }[];
    }
  | { kind: "secret"; found: string; first: boolean };

export interface PlayerResponse {
  me: MeView | null;
  card: CardView | null;
  message: string | null;
  /** Openbare sleutel waarmee de browser zich voor meldingen aanmeldt */
  pushKey: string;
  /** Alleen direct na aanmelden of herstellen */
  token?: string;
}

export interface AdminView {
  now: number;
  /** Alleen van testspelers krijgt de beheerder een sleutel */
  testers: { name: string; token: string }[];
  cards: {
    code: string; kind: CardKind; number: number; written: boolean;
    place: string; content: SecretContent; name?: string; action?: PlaceAction; enabled?: boolean; owner: string | null;
  }[];
  game: null | {
    phase: Phase; round: number; roundEndsAt: number; roundMinutes: number; hintMinutes: number;
    pings: { id: string; at: number; text: string; sent: boolean; reached: number; failed: number; waiting: number }[];
    players: {
      id: string; name: string; present: boolean; score: number; recovery: string;
      reachable: boolean; hasPass: boolean; knowsPlaces: boolean;
    }[];
  };
}
