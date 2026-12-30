// Waarmee een nieuw spel begint. Echte lijnen horen hier niet: deze code is openbaar en gasten kunnen meelezen.
// Die laad je in /beheer uit een bestand, en staan daarna alleen in de database.
import type { Offer, OfferGet } from "./content";
import type { Line } from "./lines";

const offer = (get: OfferGet, label = "", cost = 0, wait = 0): Offer => ({ id: get, get, arg: "", label, cost, wait });
/** Voorbeelden voor een allereerste spel. Daarna zijn het gewone locaties, die je kunt aanpassen en weghalen. */
export const EXAMPLES: { id: string; /** Zo heette deze soort tot 0.20 */ was: string; name: string; text: string; offers: Offer[] }[] = [
  { id: "BAR", was: "bar", name: "De bar", offers: [offer("hint", "Koop een geheim", 1), offer("peek", "", 1)],
    text: "De barman hoort alles en onthoudt alleen wat geld oplevert." },
  { id: "ROULETTE", was: "roulette", name: "De roulettetafel", offers: [offer("gamble")],
    text: "Eén keer per kwartier pak je een gratis fiche, of zet je er een in. Win je, dan krijg je er 2 terug." },
  { id: "WC", was: "mailbox", name: "De WC", offers: [], text: "De enige deur in huis die op slot mag. Gebruik je tijd goed." },
  { id: "KEUKEN", was: "lab", name: "De keuken", offers: [offer("picklock", "Maak een loper", 2, 30)],
    text: "Tussen de pannen staat een laboratorium. Met een loper open je een kluisje zonder iets over de eigenaar te weten." },
  { id: "TUIN", was: "meeting", name: "De tuin", offers: [offer("meet")],
    text: "Ontmoetingsplek. Scan hier binnen 2 minuten met een ander, dan krijgen jullie allebei een fiche. Eén keer per avond met dezelfde persoon." },
  { id: "SCHUUR", was: "stock", name: "De schuur", offers: [offer("disguise", "Pak een vermomming", 0, 30)],
    text: "Tussen de tuinstoelen ligt elk halfuur een vermomming klaar. Bij je volgende bezoek ergens anders laat je dan vanzelf een valse codenaam achter." },
  { id: "KAPSTOK", was: "coats", name: "De kapstok", offers: [offer("hint", "Zoek een aanwijzing", 0, 30)],
    text: "Agenten laten altijd iets slingeren. De echte jaszakken blijven dicht, dit gaat via je telefoon." },
  { id: "BALKON", was: "balcony", name: "Het balkon", offers: [offer("busy")],
    text: "Van hieruit hoor je waar het druk is. Dit telt de bezoekers van het laatste halfuur." },
  { id: "KLUISJES", was: "lockers", name: "De kluisjes", offers: [offer("lockers")],
    text: "Elke gast heeft hier een kluisje met de eigen codenaam erin. Dat van een ander gaat open als je iets over diegene weet." },
  { id: "GASTENBOEK", was: "guestbook", name: "Het gastenboek", offers: [offer("book")], text: "Een echt gastenboek. Schrijf iets als je dat leuk vindt." },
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
