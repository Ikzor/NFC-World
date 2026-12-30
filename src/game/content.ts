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

/** Wat je op een locatie kunt doen. Dit lijstje staat vast; de locaties zelf maakt de beheerder. */
export type OfferGet = "hint" | "item" | "chip" | "picklock" | "disguise" | "note" | "line" | "peek" | "gamble" | "meet" | "busy" | "lockers" | "book";
/** Eén ding op een locatie. arg: de spullen, de tekst of de lijn. label: leeg is de gewone knoptekst. wait: minuten tussen twee keer; 0 is altijd, null is één keer. */
export interface Offer { id: string; get: OfferGet; arg: string; label: string; cost: number; wait: number | null }
/** Zonder button heeft het eigen knoppen en regels, en kan het maar één keer op een locatie. */
export const OFFERS: Record<OfferGet, { label: string; button?: string }> = {
  hint: { label: "Een feit over een ander krijgen", button: "Zoek een aanwijzing" },
  item: { label: "Spullen krijgen", button: "Pak het" },
  chip: { label: "Een fiche krijgen", button: "Pak een fiche" },
  picklock: { label: "Een loper krijgen", button: "Maak een loper" },
  disguise: { label: "Een vermomming krijgen", button: "Pak een vermomming" },
  note: { label: "Een tekst lezen", button: "Lees het" },
  line: { label: "Een opdracht krijgen", button: "Neem de opdracht aan" },
  peek: { label: "Vragen wie er ergens anders was" },
  gamble: { label: "Gokken om fiches" },
  meet: { label: "Samen scannen voor een fiche" },
  busy: { label: "Horen waar het druk is" },
  lockers: { label: "Inbreken in kluisjes" },
  book: { label: "In het gastenboek schrijven" },
};
export const OFFER_GETS = Object.keys(OFFERS) as OfferGet[];
export const can = (c: { offers?: Offer[] }, get: OfferGet) => !!c.offers?.some((o) => o.get === get);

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

