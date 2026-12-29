// Tabblad Kaartjes: maken, schrijven, en kiezen wat elk kaartje doet
import { PLACE_ACTIONS, PLACES } from "../game/content";
import type { AdminView } from "../game/views";
import { confirmButton, h } from "./dom";
import { nfcSupported } from "./nfc";
import { act, cardName, cardUrl, type CardRow } from "./state";
import { checkCards, wipeCards, writeCards } from "./writer";

function actionSelect(chosen?: string) {
  return h("select", {}, ...PLACE_ACTIONS.map((a) => h("option", { value: a, selected: a === chosen }, PLACES[a].label)));
}

function placeForm(c: CardRow): HTMLElement {
  const name = h("input", { value: c.name!, maxlength: "30", required: true });
  const action = actionSelect(c.action);
  const enabled = h("input", { type: "checkbox", checked: !!c.enabled });
  const story = h("textarea", { rows: "3", maxlength: "500", placeholder: PLACES[c.action!].text });
  story.value = c.story ?? "";
  return h("details", {}, h("summary", {}, c.enabled ? PLACES[c.action!].label : "Doet niet mee"),
    h("form", { submit: (e) => {
      e.preventDefault();
      void act("setPlace", { code: c.code, name: name.value, action: action.value, enabled: enabled.checked, story: story.value });
    } },
      h("label", {}, "Naam", name), h("label", {}, "Wat kun je er doen", action),
      h("label", {}, "Eigen omschrijving", story),
      h("label", { class: "check" }, enabled, "Doet mee"),
      h("button", { type: "submit", class: "quiet" }, "Bewaar")));
}

function propForm(c: CardRow): HTMLElement {
  const name = h("input", { value: c.name!, maxlength: "30", required: true });
  const story = h("textarea", { rows: "3", maxlength: "500", placeholder: "Er gebeurt niets. Nog niet." });
  story.value = c.story ?? "";
  return h("details", {}, h("summary", {}, "Naam en tekst"),
    h("form", { submit: (e) => { e.preventDefault(); void act("setProp", { code: c.code, name: name.value, story: story.value }); } },
      h("label", {}, "Naam", name), h("label", {}, "Wat lees je als er niets te doen is", story),
      h("button", { type: "submit", class: "quiet" }, "Bewaar")));
}

/** Lijnen verwijzen naar een plek. Hier kies je welk kaartje dat is. */
function spotsPanel(v: AdminView): HTMLElement {
  const cards = v.cards.filter((c) => ["place", "prop", "secret"].includes(c.kind));
  const used = (id: string) => v.lines.some((l) => l.on && JSON.stringify(l).includes(`"${id}"`) || l.on && JSON.stringify(l).includes(`"spot:${id}"`));
  const open = v.spots.filter((s) => !s.now && used(s.id));
  const name = h("input", { maxlength: "30", required: true, placeholder: "Bijv. De koffer" });
  return h("section", { class: "panel" }, h("h2", {}, "Plekken in de lijnen"),
    ...open.map((s) => h("div", { class: "row" }, h("strong", {}, s.name), h("span", { class: "small" }, "nog geen kaartje"),
      h("button", { type: "button", class: "small-button", click: () => void act("addProp", { name: s.name.slice(0, 30), spot: s.id }) }, "Maak kaartje"))),
    h("details", {}, h("summary", {}, "Welk kaartje hoort bij welke plek"),
      ...v.spots.map((s) => {
        const card = h("select", { change: () => void act("setSpot", { id: s.id, card: card.value || null }) },
          h("option", { value: "" }, "Geen eigen keuze"), ...cards.map((c) => h("option", { value: c.code, selected: c.code === s.now }, cardName(c))));
        return h("label", {}, s.name, card);
      })),
    h("details", {}, h("summary", {}, "Eigen voorwerp toevoegen"),
      h("form", { submit: (e) => { e.preventDefault(); void act("addProp", { name: name.value, spot: null }); } },
        h("label", {}, "Naam", name), h("button", { type: "submit", class: "quiet" }, "Voeg toe"))));
}

function placesPanel(v: AdminView): HTMLElement {
  const places = v.cards.filter((c) => c.kind === "place");
  const missing = PLACE_ACTIONS.filter((a) => !places.some((c) => c.action === a)).length;
  // De kluisjes horen bij de set, dus die tellen niet als begin
  const none = places.every((c) => c.action === "lockers" || c.action === "guestbook");
  const name = h("input", { maxlength: "30", required: true, placeholder: "Bijv. De zolder" });
  const action = actionSelect();
  return h("section", { class: "panel" }, h("h2", {}, "Locaties"),
    h("p", {}, none
      ? "Leg kaartjes op plekken in huis waar spelers informatie en fiches halen, en sporen achterlaten."
      : `${places.filter((c) => c.enabled).length} van de ${places.length} locaties doen mee. Naam, soort en aan of uit kies je hieronder per locatie.`),
    h("p", { class: "small" }, "Met 2 tot 5 spelers zijn vier of vijf locaties waarschijnlijk genoeg. Doen alleen de kluisjes mee, dan speel je zonder fiches en sporen."),
    missing > 0 && h("button", { type: "button", click: () => void act("addPlaces") },
      none ? `Maak de ${missing} locaties` : missing === 1 ? "Voeg de ontbrekende locatie toe" : `Voeg de ${missing} ontbrekende locaties toe`),
    h("details", {}, h("summary", {}, "Eigen locatie toevoegen"),
      h("form", { submit: (e) => { e.preventDefault(); void act("addPlace", { name: name.value, action: action.value }); } },
        h("label", {}, "Naam", name), h("label", {}, "Wat kun je er doen", action),
        h("button", { type: "submit", class: "quiet" }, "Voeg toe"))));
}

function cardRow(v: AdminView, c: CardRow): HTMLElement {
  const supported = nfcSupported();
  const place = h("input", { value: c.place, maxlength: "120", placeholder: "Bijv. waar de kou nooit weggaat" });
  const content = h("select", {},
    h("option", { value: "hint", selected: c.content === "hint" }, "Extra hint"),
    h("option", { value: "picklock", selected: c.content === "picklock" }, "Loper"),
    h("option", { value: "item", selected: c.content === "item" }, "Spullen uit een lijn"),
    h("option", { value: "none", selected: c.content === "none" }, "Alleen de tekst"));
  const item = h("select", {}, h("option", { value: "" }, "Geen"), ...v.items.map((i) => h("option", { value: i.id, selected: i.id === c.item }, i.name)));
  const story = h("textarea", { rows: "3", maxlength: "500", placeholder: "Bijv. de helft van een brief" });
  story.value = c.story ?? "";
  return h("li", { class: `card-row ${c.kind}` },
    h("div", { class: "row" },
      h("strong", {}, cardName(c)),
      h("span", { class: "small" }, [c.owner ? `van ${c.owner}` : "", c.written ? "geschreven" : "nog leeg"].filter(Boolean).join(", ")),
      supported && h("button", { type: "button", class: "small-button", click: () => writeCards([c]) }, c.written ? "Opnieuw" : "Schrijf")),
    c.kind === "secret" && h("form", {
      class: "secret-form",
      submit: (e) => { e.preventDefault(); void act("setSecret", { code: c.code, place: place.value, content: content.value, item: item.value, story: story.value }); },
    }, h("label", {}, "Raadsel over de verstopplek", place), h("label", {}, "Wat lees je als je hem vindt", story), h("label", {}, "Wat krijg je erbij", content), h("label", {}, "Welke spullen", item),
      h("button", { type: "submit", class: "quiet" }, "Bewaar")),
    c.kind === "place" && placeForm(c),
    c.kind === "prop" && propForm(c),
    h("details", {}, h("summary", {}, "Link en meer"),
      h("p", { class: "link" }, h("a", { href: cardUrl(c), target: "_blank" }, cardUrl(c))),
      h("div", { class: "buttons" },
        h("button", { type: "button", class: "quiet", click: (e) => {
          const b = e.currentTarget as HTMLButtonElement;
          navigator.clipboard.writeText(cardUrl(c)).then(() => { b.textContent = "Gekopieerd"; }, () => { b.textContent = "Kopiëren lukt niet"; });
        } }, "Kopieer link"),
        h("button", { type: "button", class: "quiet", click: () => void act("setWritten", { code: c.code, written: !c.written }) },
          c.written ? "Markeer als leeg" : "Markeer als geschreven"),
        confirmButton("Verwijder", "Zeker weten?", () => void act("deleteCard", { code: c.code })))));
}

/** Hoeveel gasten nu geen pas kunnen pakken */
export const passesShort = (v: AdminView) => {
  const waiting = v.game?.players.filter((p) => p.present && !p.hasPass).length ?? 0;
  return Math.max(0, waiting - v.cards.filter((c) => c.kind === "pass" && !c.owner).length);
};

function passesPanel(v: AdminView): HTMLElement {
  const passes = v.cards.filter((c) => c.kind === "pass");
  const free = passes.filter((c) => !c.owner).length;
  const short = passesShort(v);
  const add = (kind: "pass" | "secret", count: number, label: string, cls = "quiet") =>
    h("button", { type: "button", class: cls, click: () => void act("addCards", { kind, count }) }, label);
  return h("section", { class: "panel" }, h("h2", {}, `${passes.length} ID-kaarten, ${free} vrij`),
    h("p", {}, short > 0 ? `${short === 1 ? "Er is 1 gast" : `Er zijn ${short} gasten`} zonder ID-kaart, en er ligt geen vrije meer.`
      : "Elke gast heeft een ID-kaart nodig. Je hoeft vooraf niet te weten hoeveel er komen: het spel past zich aan wie er is."),
    h("div", { class: "buttons" },
      short > 0 && add("pass", short, short === 1 ? "Maak er 1 bij" : `Maak er ${short} bij`, ""),
      add("pass", 1, "1 ID-kaart erbij"), add("pass", 5, "5 ID-kaarten erbij"), add("secret", 1, "1 geheime kaart erbij")));
}

export function cardsTab(v: AdminView): (HTMLElement | false)[] {
  const empty = v.cards.filter((c) => !c.written);
  const has = (kind: CardRow["kind"]) => v.cards.some((c) => c.kind === kind);
  const incomplete = !has("game") || !has("door") || !has("pass") || !v.cards.some((c) => c.action === "lockers");
  return [
    !nfcSupported() && h("p", { class: "message bad" },
      "Deze browser kan geen kaartjes schrijven. Open deze pagina in Chrome op een Android-telefoon, via https. Je kunt ook elke link kopiëren en schrijven met NFC Tools."),
    h("section", { class: "panel" },
      h("h2", {}, v.cards.length === 0 ? "Maak je kaartjes" : `${v.cards.length} kaartjes, ${empty.length} nog leeg`),
      nfcSupported() && h("div", { class: "buttons" },
        empty.length > 0 && h("button", { type: "button", click: () => writeCards(empty) }, "Schrijf lege kaartjes"),
        h("button", { type: "button", class: "quiet", click: checkCards }, "Controleer een kaartje")),
      incomplete && h("p", {}, v.cards.length === 0
        ? "Je begint met een gamekaart, een uitlogkaart, de kluisjes, twee geheime kaarten en vier ID-kaarten. Komen er meer gasten, dan maak je er meer."
        : "Er ontbreekt nog een vast kaartje, zoals de uitlogkaart."),
      incomplete && h("button", { type: "button", click: () => void act("createSet") }, v.cards.length ? "Vul de set aan" : "Maak de set"),
      v.cards.length > 0 && h("p", { class: "small" }, "Bestaande kaartjes blijven geldig, ook in een nieuw spel.")),
    v.cards.length > 0 && passesPanel(v),
    placesPanel(v),
    spotsPanel(v),
    nfcSupported() && h("section", { class: "panel" }, h("h2", {}, "Kaartjes leegmaken"),
      h("p", { class: "small" }, v.game && !v.game.talk
        ? "Er loopt een spel. Alle kaartjes uit de lijst hieronder doen mee en blijven staan. Alleen kaartjes die je uit de lijst hebt verwijderd, worden leeggegooid."
        : "Er loopt geen spel, of de dossiers zijn open. Elk kaartje van dit spel dat je scant, wordt dus meteen leeggegooid."),
      h("div", { class: "buttons" },
        h("button", { type: "button", class: "quiet", click: () => void wipeCards(true) }, "Gooi inactieve kaartjes leeg"),
        h("button", { type: "button", class: "quiet", click: () => void wipeCards(false) }, "Maak één kaartje leeg"))),
    v.cards.length > 0 && h("ul", { class: "cards" }, ...v.cards.map((c) => cardRow(v, c))),
  ];
}

