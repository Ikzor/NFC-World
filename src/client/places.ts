// Tabblad Locaties: lezen, en met Bewerk zelf inrichten. Er verandert pas iets na Bewaar.
import { OFFERS, offersOf, PLACES, placeText, SPECIALS, STANDARD, type Offer, type OfferGet, type PlaceAction } from "../game/content";
import { offerProblem } from "../game/engine";
import { usedSpots } from "../game/lines";
import type { AdminView } from "../game/views";
import { cancelButton, confirmButton, h, some } from "./dom";
import { itemPick } from "./editor";
import { nfcSupported } from "./nfc";
import { scanCode } from "./play";
import { currentPlayer, phone, playerPicker, updatePhone } from "./stage";
import { act, state, type CardRow } from "./state";
import { writeCards } from "./writer";

/** code is leeg zolang de locatie nieuw is */
interface Draft { code: string; name: string; action: PlaceAction; story: string; enabled: boolean; offers: Offer[] }

let chosen: string | null = null;
let draft: Draft | null = null;
let dirty = false;
let drawn = "";
export const placesBusy = () => draft !== null;

const listBox = h("div", { class: "column line-list" });
const page = h("div", { class: "column line-page" });
const phoneBox = h("div", { class: "column phone-column" });
const layout = h("div", { class: "editor" }, listBox, page, phoneBox);
const status = h("span", { class: "small", role: "status" });
addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });

const button = (label: string, click: () => void, cls = "small-button quiet") => h("button", { type: "button", class: cls, click }, label);
const quoted = (names: string[]) => names.map((n) => `“${n}”`).join(", ");
const linesHere = (v: AdminView, code: string) => {
  const spots = v.spots.filter((s) => s.now === code).map((s) => s.id);
  return v.lines.filter((l) => [...usedSpots(l)].some((s) => spots.includes(s)));
};

function showStatus() {
  status.textContent = state.error || (dirty ? "Nog niet bewaard" : "");
  status.className = state.error ? "small bad" : "small";
}
function touch(redraw = false) {
  dirty = true;
  if (redraw) drawPage();
  else showStatus();
}
function stopEditing() {
  draft = null;
  dirty = false;
  state.error = "";
  drawn = "";
  state.render();
}
function mayLeave(): boolean {
  if (!dirty) return true;
  state.error = "Kies eerst Bewaar of Annuleer.";
  showStatus();
  status.scrollIntoView({ block: "center" });
  return false;
}
function edit(d: Draft) {
  if (!mayLeave()) return;
  draft = d;
  state.error = "";
  drawn = "";
  state.render();
  scrollTo({ top: 0 });
}
function choose(code: string) {
  if (!mayLeave()) return;
  chosen = code;
  stopEditing();
}
/** Doet iets waar een nieuwe locatie uit komt, en laat die zien */
async function create(action: string, body: object): Promise<boolean> {
  const before = new Set(state.view!.cards.map((c) => c.code));
  if (!(await act(action, body, true))) return false;
  chosen = state.view!.cards.find((c) => !before.has(c.code))?.code ?? chosen;
  return true;
}
async function save() {
  // Een mislukte poging laat alles staan, met de reden erbij
  if (await (draft!.code ? act("savePlace", { place: draft }, true) : create("savePlace", { place: draft }))) stopEditing();
  else if (state.view) showStatus();
  else state.render();
}

// ---------- lezen ----------

const often = (o: Offer) => (o.wait === null ? "Eén keer per speler." : o.wait === 0 ? "Zo vaak je wilt." : `Om de ${o.wait} ${o.wait === 1 ? "minuut" : "minuten"}.`);
function tellOffer(v: AdminView, o: Offer): HTMLElement {
  const problem = offerProblem(v, o);
  const what = o.get === "item" ? v.items.find((i) => i.id === o.arg)?.name : o.get === "line" ? v.lines.find((l) => l.id === o.arg)?.name : o.get === "note" ? o.arg : null;
  return h("article", { class: "task-card" },
    h("h3", {}, o.label || OFFERS[o.get].button),
    h("p", {}, `Je krijgt ${OFFERS[o.get].label}${what ? `: ${what}` : ""}${/[.!?]$/.test(what ?? "") ? "" : "."}`),
    h("p", { class: "small" }, `${o.cost > 0 ? `Kost ${o.cost} ${o.cost === 1 ? "fiche" : "fiches"}.` : "Gratis."} ${often(o)}`),
    problem !== null && h("p", { class: "todo-line" }, problem));
}

function readPage(v: AdminView, c: CardRow): (Node | false)[] {
  const offers = offersOf(c);
  const special = SPECIALS[c.action!];
  const lines = linesHere(v, c.code);
  const starts = lines.filter((l) => l.start === "scan" && v.spots.some((s) => s.id === l.spot && s.now === c.code));
  const player = v.game?.players.find((p) => p.id === currentPlayer());
  return [
    h("div", { class: "line-head" }, h("h2", {}, c.name!), button("Bewerk", () => edit({
      code: c.code, name: c.name!, action: c.action!, story: placeText(c), enabled: !!c.enabled, offers: structuredClone(offers),
    }), "")),
    !c.enabled && h("p", { class: "todo-line off-line" }, "Deze locatie doet nu niet mee."),
    !!placeText(c) && h("div", { class: "paper" }, h("p", { class: "story" }, placeText(c))),
    !!special && h("p", {}, `${special}.`),
    ...offers.map((o) => tellOffer(v, o)),
    !special && offers.length === 0 && h("p", {}, "Hier valt niets te halen. Je ziet wel wie er was."),
    starts.length > 0 && h("p", {}, `Een scan begint de lijn ${quoted(starts.map((l) => l.name))}.`),
    lines.length > 0 && h("p", { class: "small" }, `Komt voor in ${quoted(lines.map((l) => l.name))}.`),
    h("div", { class: "buttons" },
      !!player && !!c.enabled && button(`Scan als ${player.name}`, () => scanCode(c.code), "quiet"),
      nfcSupported() && button(c.written ? "Schrijf het kaartje opnieuw" : "Schrijf het kaartje", () => writeCards([c]), "quiet"),
      confirmButton("Verwijder", lines.length > 0 ? "Een lijn heeft hem nodig. Toch weg?" : "Zeker weten?", () => { drawn = ""; void act("deleteCard", { code: c.code }); }, "quiet")),
    !c.written && h("p", { class: "small" }, "Het kaartje is nog leeg."),
  ];
}

// ---------- bewerken ----------

function select(value: string, options: [string, string][], set: (v: string) => void, label: string) {
  const el = h("select", { "aria-label": label, change: () => { set(el.value); touch(true); } },
    !options.some(([v]) => v === value) && h("option", { value, selected: true }, "Kies..."),
    ...options.map(([v, name]) => h("option", { value: v, selected: v === value }, name)));
  return el;
}
const number = (value: number, min: number, max: number, set: (n: number) => void, label: string) => {
  const el = h("input", { type: "number", min, max, value, class: "number", "aria-label": label,
    input: () => { set(Math.max(min, Math.min(max, Math.round(Number(el.value)) || min))); touch(); } });
  return el;
};

function offerCard(v: AdminView, d: Draft, o: Offer): HTMLElement {
  const label = h("input", { value: o.label, maxlength: "40", placeholder: OFFERS[o.get].button, class: "wide-field", "aria-label": "Tekst op de knop", input: () => { o.label = label.value; touch(); } });
  const note = h("textarea", { rows: "2", maxlength: "400", placeholder: "Wat lees je?", "aria-label": "De tekst", input: () => { o.arg = note.value; touch(); } });
  note.value = o.get === "note" ? o.arg : "";
  return h("article", { class: "task-card" },
    h("div", { class: "effect" }, h("span", {}, "Je krijgt"),
      select(o.get, Object.entries(OFFERS).map(([k, x]) => [k, x.label]), (x) => { o.get = x as OfferGet; o.arg = ""; }, "Wat krijg je"),
      o.get === "item" && itemPick(o.arg, (x) => { o.arg = x; }, null, () => touch(true)),
      o.get === "line" && select(o.arg, v.lines.map((l) => [l.id, l.on ? l.name : `${l.name} (doet niet mee)`]), (x) => { o.arg = x; }, "Welke lijn")),
    o.get === "note" && note,
    h("div", { class: "effect" }, h("span", {}, "Op de knop staat"), label),
    h("div", { class: "effect" }, h("span", {}, "Kost"), number(o.cost, 0, 20, (n) => { o.cost = n; }, "Prijs in fiches"), h("span", {}, "fiches")),
    h("div", { class: "effect" }, h("span", {}, "Dit kan"),
      select(o.wait === null ? "once" : o.wait > 0 ? "wait" : "always", [["once", "één keer per speler"], ["wait", "om de zoveel minuten"], ["always", "zo vaak je wilt"]],
        (x) => { o.wait = x === "once" ? null : x === "wait" ? 30 : 0; }, "Hoe vaak"),
      !!o.wait && number(o.wait, 1, 1440, (n) => { o.wait = n; }, "Minuten"), !!o.wait && h("span", {}, "minuten")),
    h("div", {}, button("Haal weg", () => { d.offers.splice(d.offers.indexOf(o), 1); touch(true); })));
}

function editPage(v: AdminView, d: Draft): (Node | false)[] {
  const name = h("input", { value: d.name, maxlength: "30", placeholder: "Naam, bijv. De zolder", class: "title-field", "aria-label": "Naam", input: () => { d.name = name.value; touch(); } });
  const story = h("textarea", { rows: "3", maxlength: "500", placeholder: "Wat lees je als je hier scant?", "aria-label": "Tekst", input: () => { d.story = story.value; touch(); } });
  story.value = d.story;
  const on = h("input", { type: "checkbox", checked: d.enabled, change: () => { d.enabled = on.checked; touch(); } });
  return [
    h("div", { class: "edit-bar" }, button("Bewaar", () => void save(), ""), cancelButton(() => dirty, stopEditing), status),
    h("div", { class: "line-head" }, name),
    h("label", { class: "check" }, on, "Doet mee"),
    h("div", { class: "paper" }, story),
    h("label", {}, "Wat gebeurt hier verder?", select(SPECIALS[d.action] ? d.action : "", [["", "Niets bijzonders"], ...Object.entries(SPECIALS)],
      // Een gewone plek houdt zijn soort, tenzij hij net iets bijzonders was
      (x) => { d.action = (x || "plain") as PlaceAction; }, "Wat gebeurt hier verder")),
    ...(d.action === "guestbook" ? [] : [
      h("h3", {}, "Wat kun je hier krijgen?"),
      ...d.offers.map((o) => offerCard(v, d, o)),
      d.offers.length < 6 && h("div", {}, button("Voeg iets toe", () => {
        d.offers.push({ id: `o${Math.random().toString(36).slice(2, 9)}`, get: "hint", arg: "", label: "", cost: 0, wait: null });
        touch(true);
      }, "quiet")),
    ]),
  ];
}

function drawPage() {
  const v = state.view!;
  const card = v.cards.find((c) => c.code === chosen);
  page.replaceChildren(...some<Node>(...(draft ? editPage(v, draft) : card ? readPage(v, card)
    : [h("section", { class: "panel" }, h("h2", {}, "Nog geen locaties"), h("p", {}, "Maak er een, of voeg er links een toe."))])));
  if (draft) showStatus();
}

function drawList(v: AdminView, places: CardRow[]) {
  const about = (c: CardRow) => {
    const offers = offersOf(c);
    if (!c.enabled) return "Doet niet mee";
    if (offers.some((o) => offerProblem(v, o))) return "Nog niet af";
    return SPECIALS[c.action!]?.split(",")[0] ?? (offers[0] ? offers.map((o) => o.label || OFFERS[o.get].button).join(", ") : "Gewoon een plek");
  };
  const missing = STANDARD.filter((a) => !v.cards.some((c) => c.action === a));
  listBox.replaceChildren(...some<Node>(
    button("Nieuwe locatie", () => edit({ code: "", name: "", action: "plain", story: "", enabled: true, offers: [] }), ""),
    ...places.map((c) => h("button", { type: "button", class: `line-row ${c.enabled ? "" : "off"}`, "aria-pressed": c.code === chosen && draft?.code !== "" ? "true" : "false", click: () => choose(c.code) },
      h("strong", {}, c.name!), h("span", {}, about(c)))),
    missing.length > 0 && h("section", { class: "group" }, h("h3", {}, "Klaar om toe te voegen"),
      ...missing.map((a) => h("button", { type: "button", class: "line-row off", click: async () => {
        if (!mayLeave()) return;
        if (await create("addPlace", { name: PLACES[a].name, action: a })) stopEditing();
        else state.render();
      } }, h("strong", {}, `+ ${PLACES[a].name}`))))));
}

export function placesTab(v: AdminView): HTMLElement {
  const places = v.cards.filter((c) => c.kind === "place");
  if (!places.some((c) => c.code === chosen)) chosen = places[0]?.code ?? null;
  drawList(v, places);
  const players = v.game?.players ?? [];
  if (players.length > 0) {
    updatePhone(v);
    if (phone.parentElement !== phoneBox) phoneBox.replaceChildren(h("h2", {}, "Probeer het uit"), h("div", {}), phone);
    phoneBox.children[1]!.replaceChildren(playerPicker(v));
  } else phoneBox.replaceChildren(h("section", { class: "panel" }, h("p", {}, "Wil je het uitproberen? Zet bij Regie eerst een spel klaar.")) as Node);
  // Tijdens het bewerken blijven de velden staan
  const now = draft ? `bewerk ${draft.code}` : JSON.stringify([chosen, places, v.spots, v.lines.map((l) => [l.id, l.rev]), v.items, currentPlayer()]);
  if (now !== drawn) { drawn = now; drawPage(); }
  return layout;
}
