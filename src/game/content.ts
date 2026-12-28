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

/** Wat je op een locatie kunt doen. Naam en plek kiest de beheerder zelf. */
export type PlaceAction = "bar" | "roulette" | "mailbox" | "lab" | "meeting" | "stock" | "coats" | "balcony" | "lockers" | "guestbook";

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
    text: "Tussen de pannen staat een laboratorium. Met een loper open je een kluisje zonder iets over de eigenaar te weten.",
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
  lockers: {
    name: "De kluisjes", label: "Inbreken in een kluisje", button: null, cost: 0, wait: 0,
    text: "Elke gast heeft hier een kluisje met de eigen codenaam erin. Dat van een ander gaat open als je iets over diegene weet.",
  },
  guestbook: {
    name: "Het gastenboek", label: "Aankomst en vertrek", button: null, cost: 0, wait: 0,
    text: "Hier staat wie er is en wie al weg is. Een goede agent leest altijd even mee.",
  },
};
export const PLACE_ACTIONS = Object.keys(PLACES) as PlaceAction[];

/**
 * Alle teksten van het verhaal. Dit zijn alleen de beginwaarden: de beheerder past ze aan in /beheer,
 * zodat het verhaal kan wisselen zonder codewijziging. {naam} wordt een naam. Bij `lines` is elke regel een keuze.
 */
export const TEXTS = {
  sender: { label: "Wie stuurt de missies en berichten", value: "de Dienst" },
  title: { label: "Titel op de startpagina", value: "Vertrouw niemand." },
  intro: { label: "Welkom bij het aanmelden", value: "Je bent zojuist gerekruteerd. Onder welke naam kent men je hier?" },
  mission: { label: "Melding bij een missie of opdracht", value: "Er is een nieuwe missie voor u. Open uw dossier." },
  hint: { label: "Melding bij een hint voor iedereen", value: "U weet nu iets meer. Open uw dossier." },
  quiet: {
    label: "Als er geen missie wacht",
    value: "Er wacht nu geen missie op je. Dat hoeft ook niet. Scan wat je tegenkomt, praat met iemand die je niet vertrouwt, en onthoud wat niet klopt.",
  },
  known: { label: "Als iemand de missie al had gedaan", value: "Dat wist u al. Indrukwekkend." },
  envelope: { label: "In de lege envelop, als een ander eerder was", value: "Groeten van {naam}." },
  talk: {
    label: "Vragen bij het napraten, één per regel", lines: true,
    value: "Wat is het raarste wat je hebt ontdekt?\nWat snap je nog steeds niet?\nWie vertrouwde je ten onrechte?",
  },
  end: { label: "Laatste zin bij het napraten", value: "Er was meer." },
  letters: {
    label: "Zinnen voor de anonieme briefjes, één per regel", lines: true,
    value: [
      "Vertrouw {naam} niet.", "{naam} weet meer dan goed voor je is.", "{naam} zocht net naar jou.",
      "Vraag {naam} eens naar Lissabon.", "{naam} is onschuldig. Waarschijnlijk.", "Let op de glimlach van {naam}.",
      "Geloof alles wat {naam} zegt. Of juist niet.", "{naam} heeft hier net iets verstopt.",
    ].join("\n"),
  },
  words: {
    label: "Woorden om iemand te laten zeggen, één per regel", lines: true,
    value: [
      "pinguïn", "augurk", "trombone", "camping", "tandarts", "kameel", "vulkaan", "stofzuiger",
      "bowlingbaan", "flamingo", "zwembad", "paraplu", "rotonde", "accordeon",
    ].join("\n"),
  },
  heroes: {
    label: "Helden om op te proosten, één per regel", lines: true,
    value: [
      "kolonel Karnemelk", "tante Truus de Onverschrokken", "kapitein Kruimel", "ridder Rookworst",
      "professor Pantoffel", "gravin van Gangpad",
    ].join("\n"),
  },
} satisfies Record<string, { label: string; value: string; lines?: true }>;
export type TextKey = keyof typeof TEXTS;
export const TEXT_KEYS = Object.keys(TEXTS) as TextKey[];

/**
 * Voorbeelden van events, om mee te beginnen en in /beheer aan te passen.
 * ?1 en ?2 zijn locaties die het spel bij elke start zelf kiest.
 */
export const EVENT_EXAMPLES = [
  {
    name: "De overdracht",
    steps: [
      { role: 1, kind: "watch", start: "time", wait: 0, place: "?1", minutes: 7, text: "Binnen een paar minuten levert iemand iets af bij {plek}. Zoek een plek met goed zicht, neem iets te drinken mee en onthoud wie het is." },
      { role: 2, kind: "go", start: "time", wait: 1, place: "?1", minutes: 5, text: "Breng een servet naar {plek} en laat het daar achter alsof het niets betekent. Er kijkt iemand mee. Zorg dat die niets doorheeft." },
    ],
  },
  {
    name: "De estafette",
    steps: [
      { role: 1, kind: "go", start: "time", wait: 0, place: "?1", minutes: 10, text: "Ga naar {plek}. Daar hoor je wat er van je verwacht wordt. Kom alleen." },
      { role: 1, kind: "watch", start: "done", wait: 0, place: "?2", minutes: 8, text: "Goed dat je er was. Er is een tweede agent onderweg naar {plek}. We willen weten wie dat is." },
      { role: 2, kind: "go", start: "time", wait: 1, place: "?2", minutes: 6, text: "Ga naar {plek} en kijk daar of alles nog op zijn plaats staat. Je wordt mogelijk gevolgd. Loop dus niet in een rechte lijn." },
    ],
  },
  {
    name: "De tussenpersoon",
    steps: [
      { role: 1, kind: "watch", start: "time", wait: 0, place: "?1", minutes: 12, text: "Bij {plek} wisselt vanavond iets van eigenaar. Er zijn twee mensen bij betrokken. Eén naam is genoeg." },
      { role: 2, kind: "go", start: "time", wait: 1, place: "?1", minutes: 5, text: "Leg iets kleins neer bij {plek}. Een muntje, een kurk, wat je maar hebt. Iemand haalt het zo op. Blijf niet staan kijken." },
      { role: 3, kind: "go", start: "done", wait: 1, place: "?1", minutes: 5, text: "Bij {plek} ligt sinds kort iets kleins dat daar niet hoort. Haal het op voordat een ander dat doet." },
    ],
  },
  {
    name: "Er zit een lek",
    steps: [
      { role: 0, kind: "note", start: "time", wait: 0, place: "", minutes: 0, text: "Er zit een lek in deze kamer. Doe vooral gewoon." },
      { role: 1, kind: "watch", start: "time", wait: 1, place: "?1", minutes: 8, text: "Het lek laat zich binnenkort zien bij {plek}. Kijk wie er komt en zeg er nog niets over." },
      { role: 2, kind: "go", start: "time", wait: 1, place: "?1", minutes: 6, text: "Ze denken dat er een lek is, en ze denken aan jou. Haal bij {plek} weg wat je daar hebt laten liggen." },
    ],
  },
];
