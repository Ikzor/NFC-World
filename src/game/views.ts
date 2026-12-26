// Wat de server naar de telefoon stuurt. Bevat alleen wat die speler mag weten.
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
  hasVault: boolean;
  picklocks: number;
  mission: MissionView | null;
  known: { name: string; codename: string }[];
  notes: string[];
  log: { at: number; text: string }[];
  standings: { name: string; score: number; present: boolean }[];
  results: { name: string; score: number; codenames: string[]; cover: string[] }[] | null;
}

export type CardView =
  | { kind: "game" }
  | { kind: "unclaimed"; card: "pass" | "vault"; number: number; alreadyHasOne: boolean }
  | { kind: "ownPass" }
  | { kind: "ownVault" }
  | { kind: "pass"; owner: string; active: boolean; blockedUntil: number | null }
  | {
      kind: "vault"; owner: string; active: boolean; blockedUntil: number | null;
      codename: string | null; question: string; options: string[]; canPick: boolean;
    }
  | { kind: "secret"; found: string; first: boolean };

export interface PlayerResponse {
  me: MeView | null;
  card: CardView | null;
  message: string | null;
  /** Alleen direct na aanmelden of herstellen */
  token?: string;
}

export interface AdminView {
  now: number;
  cards: {
    code: string; kind: CardKind; number: number; written: boolean;
    place: string; content: SecretContent; owner: string | null;
  }[];
  game: null | {
    phase: Phase; round: number; roundEndsAt: number; roundMinutes: number; hintMinutes: number;
    players: {
      id: string; name: string; present: boolean; score: number; recovery: string;
      hasPass: boolean; hasVault: boolean; knowsPlaces: boolean;
    }[];
  };
}
