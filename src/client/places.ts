// Tabblad Locaties: lezen, en met Bewerk zelf inrichten. Er verandert pas iets na Bewaar.
import { OFFER_GETS, OFFERS, type Offer, type OfferGet } from "../game/content";
import { MAX_OFFERS, offerProblem } from "../game/engine";
import { FIXED, FIXED_IDS } from "../game/starts";
import type { AdminView } from "../game/views";
import { cancelButton, confirmButton, h, some } from "./dom";
import { nfcSupported } from "./nfc";
import { condRows, itemPick, linePick, newId, teamPick, tellConds } from "./pick";
import { scanCode } from "./play";
import { currentPlayer, phone, playerPicker, updatePhone } from "./stage";
import { act, cardName, state, type CardRow } from "./state";
import { writeCards } from "./writer";

/** code is leeg zolang de locatie nieuw is */
interface Draft { /** Geen locatie, maar iets waar alleen lijnen beginnen */ only?: boolean; code: string; name: string; story: string; enabled: boolean; offers: Offer[] }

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
/** Welke lijnen deze locatie gebruiken, en in hoeveel opdrachten */
const linesHere = (v: AdminView, code: string) => {
  // Twee plekken kunnen naar hetzelfde kaartje wijzen
  const lines = new Map<string, { name: string; count: number }>();
  for (const u of v.spots.filter((s) => s.now === code).flatMap((s) => s.used)) lines.set(u.line, { name: u.name, count: (lines.get(u.line)?.count ?? 0) + u.count });
  return [...lines.values()];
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
async function create(): Promise<boolean> {
  const before = new Set(state.view!.cards.map((c) => c.code));
  if (!(await act("savePlace", { place: draft }, true))) return false;
  chosen = state.view!.cards.find((c) => !before.has(c.code))?.code ?? chosen;
  return true;
}
async function save() {
  // Een mislukte poging laat alles staan, met de reden erbij
  if (await (draft!.only ? act("saveStarts", { from: draft!.code, offers: draft!.offers }, true) : draft!.code ? act("savePlace", { place: draft }, true) : create())) stopEditing();
  else if (state.view) showStatus();
  else state.render();
}

// ---------- lezen ----------

const often = (o: Offer) => (o.wait === null ? "Eén keer per speler." : o.wait === 0 ? "Zo vaak je wilt." : `Om de ${o.wait} ${o.wait === 1 ? "minuut" : "minuten"}.`);
function tellOffer(v: AdminView, o: Offer): HTMLElement {
  const { button: own, label } = OFFERS[o.get];
  if (!own) return h("article", { class: "task-card" }, h("h3", {}, label), o.cost > 0 && h("p", { class: "small" }, `Kost ${o.cost} ${o.cost === 1 ? "fiche" : "fiches"}.`));
  const problem = offerProblem(v, o);
  const what = o.get === "item" ? v.items.find((i) => i.id === o.arg)?.name : o.get === "line" ? v.lines.find((l) => l.id === o.arg)?.name : o.get === "team" ? v.teams.find((t) => t.id === o.arg)?.name : o.get === "note" ? o.arg : null;
  return h("article", { class: "task-card" },
    h("h3", {}, o.auto ? what ?? "Een lijn" : o.label || own),
    o.auto ? h("p", {}, "Begint vanzelf.") : h("p", {}, `${label}${what ? `: ${what}` : ""}${/[.!?]$/.test(what ?? "") ? "" : "."}`),
    !!o.if?.length && h("p", {}, tellConds(v, o.if)),
    !o.auto && h("p", { class: "small" }, `${o.cost > 0 ? `Kost ${o.cost} ${o.cost === 1 ? "fiche" : "fiches"}.` : "Gratis."} ${o.get === "line" ? "" : often(o)}`),
    problem !== null && h("p", { class: "todo-line" }, problem));
}

function readPage(v: AdminView, c: CardRow): (Node | false)[] {
  const offers = c.offers ?? [];
  const lines = linesHere(v, c.code);
  const player = v.game?.players.find((p) => p.id === currentPlayer());
  return [
    h("div", { class: "line-head" }, h("h2", {}, c.name!), button("Bewerk", () => edit({
      code: c.code, name: c.name!, story: c.story ?? "", enabled: !!c.enabled, offers: structuredClone(offers),
    }), "")),
    !c.enabled && h("p", { class: "todo-line off-line" }, "Deze locatie doet nu niet mee."),
    !!c.story && h("div", { class: "paper" }, h("p", { class: "story" }, c.story)),
    ...offers.map((o) => tellOffer(v, o)),
    offers.length === 0 && h("p", {}, "Hier kun je niets doen. Je ziet wel wie er was."),
    h("p", { class: "small" }, lines.length === 0 ? "Nog geen opdracht gebruikt deze locatie." : `Gebruikt in ${lines.map((l) => `“${l.name}” (${l.count} keer)`).join(", ")}.`),
    h("div", { class: "buttons" },
      !!player && !!c.enabled && button(`Scan als ${player.name}`, () => scanCode(c.code), "quiet"),
      nfcSupported() && button(c.written ? "Schrijf het kaartje opnieuw" : "Schrijf het kaartje", () => writeCards([c]), "quiet"),
      confirmButton("Verwijder", lines.length > 0 ? "Een lijn heeft hem nodig. Toch weg?" : "Zeker weten?", () => { drawn = ""; void act("deleteCard", { code: c.code }); }, "quiet")),
    !c.written && h("p", { class: "small" }, "Het kaartje is nog leeg."),
  ];
}

/** ID-kaart, binnenkomst, vaste tijden en kaarten om te vinden: daar kunnen alleen lijnen beginnen */
interface Source { code: string; name: string; text: string; offers: Offer[] }
const otherSources = (v: AdminView): Source[] => [
  ...FIXED_IDS.toReversed().map((id) => ({ code: id, name: FIXED[id].name, text: FIXED[id].text, offers: v.fixed[id] })),
  ...v.cards.filter((c) => c.kind === "prop" || c.kind === "secret").map((c) => ({ code: c.code, name: cardName(c), text: "Wie deze kaart scant, begint aan de lijn.", offers: c.offers ?? [] })),
  ...v.spots.filter((s) => !s.now && !s.gone).map((s) => ({ code: s.id, name: s.name, text: "Er is nog geen kaartje. Dat maak je bij Kaartjes.", offers: s.starts ?? [] })),
];
const sourcePage = (v: AdminView, s: Source): (Node | false)[] => [
  h("div", { class: "line-head" }, h("h2", {}, s.name), button("Bewerk", () => edit({
    only: true, code: s.code, name: s.name, story: s.text, enabled: true, offers: structuredClone(s.offers),
  }), "")),
  h("p", {}, s.text),
  ...s.offers.map((o) => tellOffer(v, o)),
  s.offers.length === 0 && h("p", {}, "Hier begint nog geen lijn."),
];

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

function offerCard(d: Draft, o: Offer): HTMLElement {
  const own = OFFERS[o.get].button;
  const label = h("input", { value: o.label, maxlength: "40", placeholder: own ?? "", class: "wide-field", "aria-label": "Tekst op de knop", input: () => { o.label = label.value; touch(); } });
  const note = h("textarea", { rows: "2", maxlength: "400", placeholder: "Wat lees je?", "aria-label": "De tekst", input: () => { o.arg = note.value; touch(); } });
  note.value = o.get === "note" ? o.arg : "";
  const redraw = () => touch(true);
  const auto = o.get === "line" && !!o.auto;
  const conds = () => condRows(o.if ?? [], d.code === "pass", (list) => { if (list.length > 0) o.if = list; else delete o.if; }, redraw);
  const drop = h("div", {}, button("Haal weg", () => { d.offers.splice(d.offers.indexOf(o), 1); touch(true); }));
  if (d.only) return h("article", { class: "task-card" }, h("div", { class: "effect" }, h("span", {}, "Begin de lijn"), linePick(o.arg, (x) => { o.arg = x; }, redraw)), conds(), drop);
  return h("article", { class: "task-card" },
    h("div", { class: "effect" },
      select(o.get, OFFER_GETS.filter((g) => g === o.get || OFFERS[g].button || !d.offers.some((x) => x.get === g)).map((g) => [g, OFFERS[g].label]),
        (x) => { delete o.auto; Object.assign(o, { get: x as OfferGet, arg: "", label: "", cost: x === "peek" ? 1 : 0 }, x === "line" ? { auto: true } : {}); if (!OFFERS[o.get].button) delete o.if; }, "Wat kun je doen"),
      o.get === "item" && itemPick(o.arg, (x) => { o.arg = x; }, null, redraw),
      o.get === "team" && teamPick(o.arg, (x) => { o.arg = x; }, redraw),
      o.get === "line" && linePick(o.arg, (x) => { o.arg = x; }, redraw),
      o.get === "line" && select(auto ? "auto" : "button", [["auto", "begint vanzelf"], ["button", "begint met een knop"]],
        (x) => { if (x === "auto") Object.assign(o, { auto: true, cost: 0, label: "" }); else delete o.auto; }, "Hoe begint de lijn")),
    o.get === "note" && note,
    !!own && !auto && h("div", { class: "effect" }, h("span", {}, "Op de knop staat"), label),
    ((!!own && !auto) || o.get === "peek") && h("div", { class: "effect" }, h("span", {}, "Kost"), number(o.cost, 0, 20, (n) => { o.cost = n; }, "Prijs in fiches"), h("span", {}, "fiches")),
    !!own && o.get !== "line" && h("div", { class: "effect" }, h("span", {}, "Dit kan"),
      select(o.wait === null ? "once" : o.wait > 0 ? "wait" : "always", [["once", "één keer per speler"], ["wait", "om de zoveel minuten"], ["always", "zo vaak je wilt"]],
        (x) => { o.wait = x === "once" ? null : x === "wait" ? 30 : 0; }, "Hoe vaak"),
      !!o.wait && number(o.wait, 1, 1440, (n) => { o.wait = n; }, "Minuten"), !!o.wait && h("span", {}, "minuten")),
    !!own && conds(), drop);
}

function editPage(d: Draft): (Node | false)[] {
  const bar = h("div", { class: "edit-bar" }, button("Bewaar", () => void save(), ""), cancelButton(() => dirty, stopEditing), status);
  const add = (offer: Partial<Offer>) => () => { d.offers.push({ id: newId("o"), get: "hint", arg: "", label: "", cost: 0, wait: null, ...offer }); touch(true); };
  if (d.only) return [bar, h("div", { class: "line-head" }, h("h2", {}, d.name)), h("p", {}, d.story), ...d.offers.map((o) => offerCard(d, o)),
    h("div", {}, button("Voeg een lijn toe", add({ get: "line", auto: true }), "quiet"))];
  const name = h("input", { value: d.name, maxlength: "30", placeholder: "Naam, bijv. De zolder", class: "title-field", "aria-label": "Naam", input: () => { d.name = name.value; touch(); } });
  const story = h("textarea", { rows: "3", maxlength: "500", placeholder: "Wat lees je als je hier scant?", "aria-label": "Tekst", input: () => { d.story = story.value; touch(); } });
  story.value = d.story;
  const on = h("input", { type: "checkbox", checked: d.enabled, change: () => { d.enabled = on.checked; touch(); } });
  return [
    bar,
    h("div", { class: "line-head" }, name),
    h("label", { class: "check" }, on, "Doet mee"),
    h("div", { class: "paper" }, story),
    h("h3", {}, "Wat kun je hier doen?"),
    ...d.offers.map((o) => offerCard(d, o)),
    d.offers.length < MAX_OFFERS && h("div", {}, button("Voeg iets toe", add({}), "quiet")),
  ];
}

function drawPage() {
  const v = state.view!;
  const card = v.cards.find((c) => c.code === chosen);
  const source = otherSources(v).find((s) => s.code === chosen);
  page.replaceChildren(...some<Node>(...(draft ? editPage(draft) : source ? sourcePage(v, source) : card ? readPage(v, card)
    : [h("section", { class: "panel" }, h("h2", {}, "Nog geen locaties"), h("p", {}, "Maak er links een."))])));
  if (draft) showStatus();
}

function drawList(v: AdminView, places: CardRow[]) {
  const about = (c: CardRow) => {
    const offers = c.offers ?? [];
    if (!c.enabled) return "Doet niet mee";
    if (offers.some((o) => offerProblem(v, o))) return "Nog niet af";
    return offers.map((o) => (o.auto ? v.lines.find((l) => l.id === o.arg)?.name : o.label) || OFFERS[o.get].button || OFFERS[o.get].label).join(", ") || "Gewoon een plek";
  };
  const row = (c: CardRow) => {
    const uses = linesHere(v, c.code).reduce((n, l) => n + l.count, 0);
    return h("button", { type: "button", class: `line-row counted ${c.enabled ? "" : "off"}`, "aria-pressed": c.code === chosen && draft?.code !== "" ? "true" : "false", click: () => choose(c.code) },
      h("strong", {}, c.name!), h("b", { class: "count", title: "Zo vaak gebruiken opdrachten deze locatie", "aria-label": `${uses} keer gebruikt in opdrachten` }, String(uses)), h("span", {}, about(c)));
  };
  const sourceRow = (s: Source) => h("button", { type: "button", class: "line-row counted", "aria-pressed": s.code === chosen && draft?.code !== "" ? "true" : "false", click: () => choose(s.code) },
    h("strong", {}, s.name), s.offers.length > 0 && h("b", { class: "count", "aria-label": `${s.offers.length} lijnen beginnen hier` }, String(s.offers.length)));
  listBox.replaceChildren(...some<Node>(
    button("Nieuwe locatie", () => edit({ code: "", name: "", story: "", enabled: true, offers: [] }), ""),
    ...places.map(row),
    places.length > 0 && h("p", { class: "small" }, "Het nummer zegt hoe vaak opdrachten een locatie gebruiken."),
    h("section", { class: "group" }, h("h3", {}, "Hier begint ook iets"), ...otherSources(v).map(sourceRow))));
}

export function placesTab(v: AdminView): HTMLElement {
  const places = v.cards.filter((c) => c.kind === "place");
  if (!places.some((c) => c.code === chosen) && !otherSources(v).some((s) => s.code === chosen)) chosen = places[0]?.code ?? null;
  drawList(v, places);
  const players = v.game?.players ?? [];
  if (players.length > 0) {
    updatePhone(v);
    if (phone.parentElement !== phoneBox) phoneBox.replaceChildren(h("h2", {}, "Probeer het uit"), h("div", {}), phone);
    phoneBox.children[1]!.replaceChildren(playerPicker(v));
  } else phoneBox.replaceChildren(h("section", { class: "panel" }, h("p", {}, "Wil je het uitproberen? Zet bij Regie eerst een spel klaar.")) as Node);
  // Tijdens het bewerken blijven de velden staan
  const now = draft ? `bewerk ${draft.code}` : JSON.stringify([chosen, places, v.spots, v.lines.map((l) => [l.id, l.rev]), v.items, v.teams, v.happenings, v.fixed, v.cards.map((c) => c.offers), currentPlayer()]);
  if (now !== drawn) { drawn = now; drawPage(); }
  return layout;
}
