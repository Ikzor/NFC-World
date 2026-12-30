export const MINUTE = 60_000;

export type FactKey = "drink" | "city" | "pet";
export const FACT_KEYS: FactKey[] = ["drink", "city", "pet"];

export const FACTS: Record<FactKey, { label: string; question: (name: string) => string; options: string[] }> = {
  drink: {
    label: "Drankje",
    question: (n) => `Wat is het drankje van ${n}?`,
    options: [
      "pepermuntthee", "tomatensap", "karnemelk", "warme chocolademelk", "gemberbier", "ijsthee met perzik",
      "espresso", "bietensap", "rode port", "kokoswater", "appelsap met prik", "droge martini",
    ],
  },
  city: {
    label: "Laatste missie",
    question: (n) => `Waar was de laatste missie van ${n}?`,
    options: [
      "Lissabon", "Istanbul", "Reykjavik", "Havana", "Monaco", "Praag",
      "Marrakesh", "Venetië", "Oslo", "Singapore", "Buenos Aires", "Terneuzen",
    ],
  },
  pet: {
    label: "Huisdier",
    question: (n) => `Wat is het huisdier van ${n}?`,
    options: [
      "een papegaai", "een schildpad", "een leguaan", "een alpaca", "een axolotl", "een teckel",
      "een kale kat", "een fret", "een kip", "een wandelende tak", "een goudvis", "een ezel",
    ],
  },
};

export const CODENAME_FIRST = [
  "Zilver", "Goud", "Nacht", "Storm", "IJs", "Vuur", "Schaduw", "Donder", "Koper", "Mist",
  "Maan", "Staal", "Winter", "Fluister", "Diamant", "Rook", "Zand", "Bliksem", "Fluweel", "Inkt",
];
export const CODENAME_LAST = [
  "vos", "uil", "wolf", "adder", "panter", "raaf", "das", "valk",
  "otter", "kraai", "tijger", "egel", "snoek", "lynx", "reiger", "mol",
];

/** Soort locatie. Naam, tekst en knoppen kiest de beheerder zelf. */
export type PlaceAction = "bar" | "roulette" | "mailbox" | "lab" | "meeting" | "stock" | "coats" | "balcony" | "lockers" | "guestbook" | "plain";

/** Wat je op een locatie kunt krijgen */
export type OfferGet = "hint" | "item" | "chip" | "picklock" | "disguise" | "note" | "line";
/** Eén knop op een locatie. arg: de spullen, de tekst of de lijn. label: leeg is de gewone knoptekst. wait: minuten tussen twee keer; 0 is altijd, null is één keer. */
export interface Offer { id: string; get: OfferGet; arg: string; label: string; cost: number; wait: number | null }
export const OFFERS: Record<OfferGet, { label: string; button: string }> = {
  hint: { label: "een feit over een ander", button: "Zoek een aanwijzing" },
  item: { label: "spullen", button: "Pak het" },
  chip: { label: "een fiche", button: "Pak een fiche" },
  picklock: { label: "een loper", button: "Maak een loper" },
  disguise: { label: "een vermomming", button: "Pak een vermomming" },
  note: { label: "een tekst om te lezen", button: "Lees het" },
  line: { label: "een opdracht", button: "Neem de opdracht aan" },
};
const offer = (get: OfferGet, label: string, cost: number, wait: number): Offer => ({ id: get, get, arg: "", label, cost, wait });

/** Wat een locatie naast de knoppen nog doet; de rest is een gewone plek */
export const SPECIALS: Partial<Record<PlaceAction, string>> = {
  bar: "Vragen wie er ergens anders was, voor 1 fiche", roulette: "Gokken om fiches", meeting: "Samen scannen voor een fiche",
  balcony: "Horen waar het druk is", lockers: "Inbreken in kluisjes", guestbook: "Schrijven in het gastenboek",
};

export const PLACES: Record<PlaceAction, {
  name: string;
  text: string;
  /** Knoppen waarmee de locatie begint; de beheerder kan ze veranderen */
  offers: Offer[];
}> = {
  bar: {
    name: "De bar", offers: [offer("hint", "Koop een geheim", 1, 0)],
    text: "De barman hoort alles en onthoudt alleen wat geld oplevert.",
  },
  roulette: {
    name: "De roulettetafel", offers: [],
    text: "Eén keer per kwartier pak je een gratis fiche, of zet je er een in. Win je, dan krijg je er 2 terug.",
  },
  mailbox: {
    name: "De WC", offers: [],
    text: "De enige deur in huis die op slot mag. Gebruik je tijd goed.",
  },
  lab: {
    name: "De keuken", offers: [offer("picklock", "Maak een loper", 2, 30)],
    text: "Tussen de pannen staat een laboratorium. Met een loper open je een kluisje zonder iets over de eigenaar te weten.",
  },
  meeting: {
    name: "De tuin", offers: [],
    text: "Ontmoetingsplek. Scan hier binnen 2 minuten met een ander, dan krijgen jullie allebei een fiche. Eén keer per avond met dezelfde persoon.",
  },
  stock: {
    name: "De schuur", offers: [offer("disguise", "Pak een vermomming", 0, 30)],
    text: "Tussen de tuinstoelen ligt elk halfuur een vermomming klaar. Bij je volgende bezoek ergens anders laat je dan vanzelf een valse codenaam achter.",
  },
  coats: {
    name: "De kapstok", offers: [offer("hint", "Zoek een aanwijzing", 0, 30)],
    text: "Agenten laten altijd iets slingeren. De echte jaszakken blijven dicht, dit gaat via je telefoon.",
  },
  balcony: {
    name: "Het balkon", offers: [],
    text: "Van hieruit hoor je waar het druk is. Dit telt de bezoekers van het laatste halfuur.",
  },
  lockers: {
    name: "De kluisjes", offers: [],
    text: "Elke gast heeft hier een kluisje met de eigen codenaam erin. Dat van een ander gaat open als je iets over diegene weet.",
  },
  guestbook: {
    name: "Het gastenboek", offers: [],
    text: "Een echt gastenboek. Schrijf iets als je dat leuk vindt.",
  },
  plain: { name: "Nieuwe locatie", offers: [], text: "" },
};
export const PLACE_ACTIONS = Object.keys(PLACES) as PlaceAction[];
/** De locaties die klaarliggen om toe te voegen */
export const STANDARD = PLACE_ACTIONS.filter((a) => a !== "plain");
/** In het gastenboek schrijf je alleen */
export const offersOf = (c: { action?: PlaceAction; offers?: Offer[] }): Offer[] => (c.action === "guestbook" ? [] : c.offers ?? PLACES[c.action!].offers);
export const placeText = (c: { action?: PlaceAction; story?: string }) => c.story ?? PLACES[c.action!].text;

/**
 * Alle teksten van het verhaal. Dit zijn alleen de beginwaarden: de beheerder past ze aan in /beheer,
 * zodat het verhaal kan wisselen zonder codewijziging.
 */
export const TEXTS = {
  sender: { label: "Wie stuurt de opdrachten en berichten", value: "de Dienst" },
  title: { label: "Titel op de startpagina", value: "Vertrouw niemand." },
  intro: { label: "Welkom bij het aanmelden", value: "Je bent zojuist gerekruteerd. Onder welke naam kent men je hier?" },
  mission: { label: "Melding bij een opdracht", value: "Er is een nieuwe opdracht voor u. Open uw dossier." },
  hint: { label: "Melding bij een hint voor iedereen", value: "U weet nu iets meer. Open uw dossier." },
  quiet: {
    label: "Als er geen opdracht wacht",
    value: "Er wacht nu niets op je. Kijk rond, en onthoud wat niet klopt.",
  },
} satisfies Record<string, { label: string; value: string }>;
export type TextKey = keyof typeof TEXTS;
export const TEXT_KEYS = Object.keys(TEXTS) as TextKey[];

