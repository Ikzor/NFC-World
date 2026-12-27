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

/** Wat je op een locatie kunt doen. Naam en plek kiest de beheerder zelf. */
export type PlaceAction = "bar" | "roulette" | "mailbox" | "lab" | "meeting" | "stock" | "coats" | "balcony";

export const PLACES: Record<PlaceAction, {
  name: string;
  /** Korte omschrijving voor de keuzelijst in beheer */
  label: string;
  text: string;
  /** Knoptekst van de gewone actie; null als kijken genoeg is of de locatie eigen knoppen heeft */
  button: string | null;
  cost: number;
  /** Zoveel minuten wachten tussen twee keer; 0 is onbeperkt */
  wait: number;
}> = {
  bar: {
    name: "De bar", label: "Geheim kopen", button: "Koop een geheim", cost: 1, wait: 0,
    text: "De barman hoort alles en onthoudt alleen wat geld oplevert.",
  },
  roulette: {
    name: "De roulettetafel", label: "Fiches winnen", button: null, cost: 1, wait: 0,
    text: "Eén keer per kwartier pak je een gratis fiche, of zet je er een in. Win je, dan krijg je er 2 terug.",
  },
  mailbox: {
    name: "De WC", label: "Anonieme briefjes", button: null, cost: 0, wait: 30,
    text: "Hier zit een geheime brievenbus. Niemand ziet wie het briefje schreef.",
  },
  lab: {
    name: "De keuken", label: "Loper maken", button: "Maak een loper", cost: 2, wait: 30,
    text: "Tussen de pannen staat een laboratorium. Met een loper breek je in bij de kluis zonder vraag.",
  },
  meeting: {
    name: "De tuin", label: "Samen een fiche verdienen", button: null, cost: 0, wait: 0,
    text: "Ontmoetingsplek. Scan hier binnen 2 minuten met een ander, dan krijgen jullie allebei een fiche. Eén keer per avond met dezelfde persoon.",
  },
  stock: {
    name: "De schuur", label: "Vermomming halen", button: "Pak een vermomming", cost: 0, wait: 30,
    text: "Tussen de tuinstoelen ligt elk halfuur een vermomming klaar. Bij je volgende bezoek ergens anders laat je dan vanzelf een valse codenaam achter.",
  },
  coats: {
    name: "De kapstok", label: "Feit over een ander", button: "Zoek een aanwijzing", cost: 0, wait: 30,
    text: "Agenten laten altijd iets slingeren. De echte jaszakken blijven dicht, dit gaat via je telefoon.",
  },
  balcony: {
    name: "Het balkon", label: "Afluisteren waar het druk is", button: null, cost: 0, wait: 0,
    text: "Van hieruit hoor je waar het druk is. Dit telt de bezoekers van het laatste halfuur.",
  },
};
export const PLACE_ACTIONS = Object.keys(PLACES) as PlaceAction[];

/** Vaste zinnen voor de brievenbus, zodat het voor iedereen leuk blijft. {n} wordt een naam. */
export const LETTERS = [
  "Vertrouw {n} niet.",
  "{n} weet meer dan goed voor je is.",
  "{n} zocht net naar jou.",
  "Vraag {n} eens naar Lissabon.",
  "{n} is onschuldig. Waarschijnlijk.",
  "Let op de glimlach van {n}.",
  "Geloof alles wat {n} zegt. Of juist niet.",
  "{n} heeft hier net iets verstopt.",
];

/** Woorden voor de missie Wachtwoord */
export const WORDS = [
  "pinguïn", "augurk", "trombone", "camping", "tandarts", "kameel", "vulkaan", "stofzuiger",
  "bowlingbaan", "flamingo", "zwembad", "paraplu", "rotonde", "accordeon",
];

/** Verzonnen helden voor de missie Proost */
export const HEROES = [
  "kolonel Karnemelk", "tante Truus de Onverschrokken", "kapitein Kruimel", "ridder Rookworst",
  "professor Pantoffel", "gravin van Gangpad",
];
