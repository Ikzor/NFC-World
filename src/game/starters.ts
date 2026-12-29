// Waarmee een nieuw spel begint. Echte lijnen horen hier niet: deze code is openbaar en gasten kunnen meelezen.
// Die laad je in /beheer uit een bestand, en staan daarna alleen in de database.
import { PLACE_ACTIONS, PLACES, type PlaceAction } from "./content";
import type { Line, Spot } from "./lines";

const PLACE_IDS: Partial<Record<PlaceAction, string>> = {
  bar: "BAR", roulette: "ROULETTE", mailbox: "WC", lab: "KEUKEN", meeting: "TUIN", stock: "SCHUUR", coats: "KAPSTOK", balcony: "BALKON", lockers: "KLUISJES",
};
export const SPOTS: Spot[] = [
  ...PLACE_ACTIONS.flatMap((action): Spot[] => (PLACE_IDS[action] ? [{ id: PLACE_IDS[action], name: PLACES[action].name, card: null, action }] : [])),
];

export const LINES: Line[] = [{
  id: "toost", rev: 1, name: "De toost", on: true, repeat: true, start: "join", spot: "",
  roles: [{ id: "gast", name: "Nieuwe gast", pick: "random" }, { id: "ander", name: "Drinkmaatje", pick: "scan" }],
  tasks: [{
    id: "TOO-1", name: "Breng een toost uit", text: "Proost met iemand. Scan daarna de ID-kaart van die persoon.",
    begin: { role: "gast", kind: "start", minutes: 0, spot: "", item: "" }, gives: "", goal: "scan", scans: [{ id: "s1", by: "", what: "any:ander" }], needs: [],
    ask: "choice", question: "", options: [], right: "", minutes: null, tries: null, clock: false,
    then: { done: [{ role: "gast", do: "chip", arg: "" }, { role: "gast", do: "hint", arg: "" }] },
  }],
}];
