import { PLACE_ACTIONS, PLACES, TEXT_KEYS, TEXTS, type TextKey } from "../game/content";
import type { EventStep, RunStep, StepKind } from "../game/events";
import type { AdminView } from "../game/views";
import { $, ApiError, clock, confirmButton, h, post, showVersion } from "./dom";
import { startKit } from "./testkit";
import { nfcSupported, readTags, wipeTag, writeUrl, type TagInfo } from "./nfc";
import { judgeTag } from "./wipe";

const TOKEN = "nfcworld.beheer";
type CardRow = AdminView["cards"][number];
const KIND = { game: "Gamekaart", pass: "Pas", secret: "Geheime kaart", place: "Locatie", door: "Uitlogkaart" } as const;

let view: AdminView | null = null;
let error = "";
let tab: "cards" | "game" | "events" | "story" = "cards";
const token = () => localStorage.getItem(TOKEN);
const cardName = (c: CardRow) => c.kind === "place" ? c.name! : ((c.kind === "game" || c.kind === "door") && c.number === 1 ? KIND[c.kind] : `${KIND[c.kind]} ${c.number}`);
const cardUrl = (c: CardRow) => `${location.origin}/k/${c.code}`;

async function act(action: string, body: object = {}): Promise<boolean> {
  try {
    view = await post<AdminView>(`admin/${action}`, token(), body);
    error = "";
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { localStorage.removeItem(TOKEN); view = null; }
    error = e instanceof Error ? e.message : String(e);
  }
  render();
  return error === "";
}

/** Testspelers klaarzetten en als jezelf naar de spelpagina */
async function testAlone(count: number) {
  if (!(await act("addTesters", { count })) || !view) return;
  startKit(view.testers, view.cards.map((c) => ({ code: c.code, name: cardName(c) + (c.owner ? ` van ${c.owner}` : "") })));
  location.href = "/";
}

// ---------- kaartjes schrijven ----------

/** Schrijft de kaartjes één voor één; tussen twee kaartjes is altijd een tik nodig. */
function writeCards(queue: CardRow[]) {
  let index = 0;
  let abort = new AbortController();
  const dialog = $("#writer") as HTMLDialogElement;
  dialog.onclose = () => abort.abort();

  const show = (...children: (Node | string | null | false | undefined)[]) =>
    dialog.replaceChildren(...children.filter((c): c is Node | string => !!c));
  const button = (label: string, click: () => void, cls = "") => h("button", { type: "button", class: cls, click }, label);
  const close = () => dialog.close();

  const start = async (overwrite: boolean) => {
    const card = queue[index]!;
    abort = new AbortController();
    const { signal } = abort;
    show(
      h("p", { class: "small" }, `Kaartje ${index + 1} van ${queue.length}`),
      h("h2", {}, cardName(card)),
      h("p", { class: "pulse" }, "Hou het kaartje tegen de achterkant van je telefoon"),
      button("Stoppen", close, "quiet"));
    try {
      const result = await writeUrl(cardUrl(card), overwrite, signal);
      if (result === "cancelled") return;
      if (result === "occupied") {
        return show(h("h2", {}, "Hier staat al iets op"),
          h("p", {}, `Hou het kaartje weg van je telefoon. Is dit echt het kaartje dat ${cardName(card)} moet worden?`),
          button("Ja, overschrijf het", () => void start(true)),
          button("Nee, ik pak een ander", () => void start(false), "quiet"),
          button("Stoppen", close, "quiet"));
      }
      const saved = await act("setWritten", { code: card.code, written: true });
      index++;
      const next = queue[index];
      show(
        h("h2", {}, "Gelukt"),
        h("p", {}, "Leg het kaartje weg en schrijf erop: ", h("strong", {}, cardName(card))),
        !saved && h("p", { class: "message bad" }, "Het vinkje is niet opgeslagen, maar het kaartje werkt wel."),
        next && button(`Volgende: ${cardName(next)}`, () => void start(false)),
        button(next ? "Later verder" : "Klaar", close, next ? "quiet" : ""));
    } catch (e) {
      show(h("h2", {}, "Dat lukte niet"), h("p", {}, e instanceof Error ? e.message : String(e)),
        button("Opnieuw", () => void start(overwrite)), button("Stoppen", close, "quiet"));
    }
  };
  dialog.showModal();
  void start(false);
}

function checkCards() {
  const abort = new AbortController();
  const dialog = $("#writer") as HTMLDialogElement;
  dialog.onclose = () => abort.abort();
  const result = h("p", { class: "pulse" }, "Hou een kaartje tegen de achterkant van je telefoon");
  dialog.replaceChildren(h("h2", {}, "Kaartje controleren"), result,
    h("button", { type: "button", class: "quiet", click: () => dialog.close() }, "Klaar"));
  dialog.showModal();
  const say = (text: string) => { result.className = "hint"; result.textContent = text; };
  readTags(abort.signal, (tag) => {
    const found = view?.cards.find((c) => tag.url === cardUrl(c));
    const oldAddress = view?.cards.find((c) => tag.url?.endsWith(`/k/${c.code}`));
    if (found) say(`Dit is ${cardName(found)}. Hij werkt.`);
    else if (oldAddress) say(`Dit is ${cardName(oldAddress)}, maar met een oud webadres. Schrijf hem opnieuw.`);
    else if (tag.empty) say("Dit is een leeg NFC-kaartje. Het is te lezen en waarschijnlijk te beschrijven.");
    else say(`Dit is een NFC-kaartje met iets anders erop${tag.url ? `: ${tag.url}` : "."}`);
  }, () => say("Er is een kaartje, maar deze telefoon kan het niet lezen. Het type past waarschijnlijk niet."))
    .catch((e: unknown) => say(e instanceof Error ? e.message : String(e)));
}

/** Automatisch: wist elk inactief kaartje meteen. Anders: één kaartje, na bevestiging. */
async function wipeCards(automatic: boolean) {
  // Eerst de laatste stand, zodat een net gestart spel meetelt
  if (!(await act("state"))) return;
  const abort = new AbortController();
  const dialog = $("#writer") as HTMLDialogElement;
  dialog.onclose = () => abort.abort();
  const ask = "Hou een kaartje tegen de achterkant van je telefoon";
  const result = h("p", { class: "pulse", role: "status" }, ask);
  const extra = h("div", { class: "buttons" });
  const counter = h("p", { class: "small" });
  dialog.replaceChildren(
    h("h2", {}, automatic ? "Inactieve kaartjes leeggooien" : "Eén kaartje leegmaken"),
    result, extra, counter,
    h("button", { type: "button", class: "quiet", click: () => dialog.close() }, "Klaar"));
  dialog.showModal();
  const say = (text: string, waiting = false) => { result.className = waiting ? "pulse" : "hint"; result.textContent = text; };

  let busy = false;
  let wiped = 0;
  let last = { serial: "", at: 0 };
  /** Het kaartje waarvoor op "Ja" is getikt */
  let confirmed: TagInfo | null = null;
  const same = (a: TagInfo, b: TagInfo) => a.serial === b.serial && a.url === b.url;

  const wipe = async (tag: TagInfo, card: CardRow | null, name: string) => {
    busy = true;
    say(`${name} wordt leeggemaakt. Hou stil.`, true);
    const ok = await wipeTag();
    busy = false;
    last = { serial: tag.serial, at: Date.now() };
    if (!ok) return say(`${name} is niet leeggemaakt. Hou het kaartje iets langer stil en probeer het opnieuw.`);
    confirmed = null;
    wiped++;
    counter.textContent = `${wiped} leeggemaakt`;
    navigator.vibrate?.(60);
    const saved = !card || (await act("setWritten", { code: card.code, written: false }));
    say(`${name} is leeg.${saved ? "" : " Alleen het vinkje in de lijst is niet bijgewerkt."} Pak het volgende kaartje.`);
  };

  const onTag = (tag: TagInfo) => {
    if (busy || !view || abort.signal.aborted) return;
    const verdict = judgeTag(tag, view, location.origin);
    // Hetzelfde kaartje dat nog tegen de telefoon ligt
    if (verdict.kind === "empty" && tag.serial === last.serial && Date.now() - last.at < 5000) return;
    extra.replaceChildren();
    if (verdict.kind === "empty") return say("Dit kaartje is al leeg.");
    const card = verdict.kind === "foreign" ? null : verdict.card;
    const name = card ? cardName(card) : verdict.kind === "foreign" ? "Dit kaartje" : "Een oud kaartje";

    if (automatic) {
      if (verdict.kind === "active") return say(`${name} doet nog mee aan het spel en blijft zoals hij is.`);
      if (verdict.kind === "foreign") return say("Hier staat iets op dat niet van dit spel is. Ik laat het staan.");
      return void wipe(tag, card, name);
    }
    if (confirmed) {
      if (same(confirmed, tag)) return void wipe(tag, card, name);
      confirmed = null;
    }
    say(verdict.kind === "active" ? `Dit is ${name}. Hij doet nog mee aan het spel.`
      : verdict.kind === "foreign" ? `Hier staat iets op dat niet van dit spel is${tag.url ? `: ${tag.url}` : "."}`
      : card ? `Dit is ${name}.` : "Dit is een oud kaartje dat niet meer in je set zit.");
    extra.replaceChildren(h("button", { type: "button", click: () => {
      confirmed = tag;
      extra.replaceChildren();
      say("Hou hetzelfde kaartje nog een keer tegen je telefoon", true);
    } }, "Ja, maak dit leeg"));
  };

  readTags(abort.signal, onTag, () => { if (!busy) say("Dit kaartje is niet te lezen."); })
    .catch((e: unknown) => say(e instanceof Error ? e.message : String(e)));
}

// ---------- pagina's ----------

function login(): HTMLElement {
  const input = h("input", { type: "password", required: true, autocomplete: "current-password" });
  return h("form", {
    class: "panel",
    submit: async (e) => {
      e.preventDefault();
      try {
        const r = await post<{ token: string }>("admin/login", null, { password: input.value });
        localStorage.setItem(TOKEN, r.token);
        await act("state");
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        render();
      }
    },
  }, h("h2", {}, "Beheer"), h("label", {}, "Wachtwoord", input), h("button", { type: "submit" }, "Log in"));
}

function numberInput(value: number, min: number, max: number) {
  return h("input", { type: "number", value, min, max, required: true, inputmode: "numeric" });
}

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

function cardRow(c: CardRow): HTMLElement {
  const supported = nfcSupported();
  const place = h("input", { value: c.place, maxlength: "120", placeholder: "Bijv. waar de kou nooit weggaat" });
  const content = h("select", {},
    h("option", { value: "hint", selected: c.content === "hint" }, "Extra hint"),
    h("option", { value: "picklock", selected: c.content === "picklock" }, "Loper"),
    h("option", { value: "none", selected: c.content === "none" }, "Alleen de tekst"));
  const story = h("textarea", { rows: "3", maxlength: "500", placeholder: "Bijv. de helft van een brief" });
  story.value = c.story ?? "";
  return h("li", { class: `card-row ${c.kind}` },
    h("div", { class: "row" },
      h("strong", {}, cardName(c)),
      h("span", { class: "small" }, [c.owner ? `van ${c.owner}` : "", c.written ? "geschreven" : "nog leeg"].filter(Boolean).join(", ")),
      supported && h("button", { type: "button", class: "small-button", click: () => writeCards([c]) }, c.written ? "Opnieuw" : "Schrijf")),
    c.kind === "secret" && h("form", {
      class: "secret-form",
      submit: (e) => { e.preventDefault(); void act("setSecret", { code: c.code, place: place.value, content: content.value, story: story.value }); },
    }, h("label", {}, "Raadsel over de verstopplek", place), h("label", {}, "Wat lees je als je hem vindt", story), h("label", {}, "Wat krijg je erbij", content),
      h("button", { type: "submit", class: "quiet" }, "Bewaar")),
    c.kind === "place" && placeForm(c),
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
const passesShort = (v: AdminView) => {
  const waiting = v.game?.players.filter((p) => p.present && !p.hasPass).length ?? 0;
  return Math.max(0, waiting - v.cards.filter((c) => c.kind === "pass" && !c.owner).length);
};

function passesPanel(v: AdminView): HTMLElement {
  const passes = v.cards.filter((c) => c.kind === "pass");
  const free = passes.filter((c) => !c.owner).length;
  const short = passesShort(v);
  const add = (kind: "pass" | "secret", count: number, label: string, cls = "quiet") =>
    h("button", { type: "button", class: cls, click: () => void act("addCards", { kind, count }) }, label);
  return h("section", { class: "panel" }, h("h2", {}, `${passes.length} passen, ${free} vrij`),
    h("p", {}, short > 0 ? `${short === 1 ? "Er is 1 gast" : `Er zijn ${short} gasten`} zonder pas, en er ligt geen vrije meer.`
      : "Elke gast heeft een pas nodig. Je hoeft vooraf niet te weten hoeveel er komen: het spel past zich aan wie er is."),
    h("div", { class: "buttons" },
      short > 0 && add("pass", short, short === 1 ? "Maak er 1 bij" : `Maak er ${short} bij`, ""),
      add("pass", 1, "1 pas erbij"), add("pass", 5, "5 passen erbij"), add("secret", 1, "1 geheime kaart erbij")));
}

function cardsTab(v: AdminView): (HTMLElement | false)[] {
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
        ? "Je begint met een gamekaart, een uitlogkaart, de kluisjes, twee geheime kaarten en vier passen. Komen er meer gasten, dan maak je passen bij."
        : "Er ontbreekt nog een vast kaartje, zoals de uitlogkaart."),
      incomplete && h("button", { type: "button", click: () => void act("createSet") }, v.cards.length ? "Vul de set aan" : "Maak de set"),
      v.cards.length > 0 && h("p", { class: "small" }, "Bestaande kaartjes blijven geldig, ook in een nieuw spel.")),
    v.cards.length > 0 && passesPanel(v),
    placesPanel(v),
    nfcSupported() && h("section", { class: "panel" }, h("h2", {}, "Kaartjes leegmaken"),
      h("p", { class: "small" }, v.game && !v.game.talk
        ? "Er loopt een spel. Alle kaartjes uit de lijst hieronder doen mee en blijven staan. Alleen kaartjes die je uit de lijst hebt verwijderd, worden leeggegooid."
        : "Er loopt geen spel, of de dossiers zijn open. Elk kaartje van dit spel dat je scant, wordt dus meteen leeggegooid."),
      h("div", { class: "buttons" },
        h("button", { type: "button", class: "quiet", click: () => void wipeCards(true) }, "Gooi inactieve kaartjes leeg"),
        h("button", { type: "button", class: "quiet", click: () => void wipeCards(false) }, "Maak één kaartje leeg"))),
    v.cards.length > 0 && h("ul", { class: "cards" }, ...v.cards.map(cardRow)),
  ];
}

const PINGS = { mission: "Een missie voor iedereen", hint: "Een hint voor iedereen", text: "Een eigen bericht" };
const EMPTY = { kind: "mission" as keyof typeof PINGS, text: "", at: "", minutes: "60", times: "0" };
/** Half ingevuld formulier; de pagina ververst zichzelf af en toe */
let draft = { ...EMPTY };

async function sendPing(at: number | null) {
  const { kind, text } = draft;
  const times = Number(draft.times);
  if (!(await act("addPing", { kind, text, at, minutes: times > 0 ? Number(draft.minutes) : null, times }))) return;
  draft = { ...EMPTY };
  render();
  // Even later staat er hoeveel telefoons bereikt zijn
  if (at === null) setTimeout(() => { if (!draft.text) void act("state"); }, 3000);
}

function pingsPanel(g: NonNullable<AdminView["game"]>): HTMLElement {
  const present = g.players.filter((p) => p.present);
  const reachable = present.filter((p) => p.reachable).length;
  const kind = h("select", { change: () => { draft.kind = kind.value as keyof typeof PINGS; render(); } },
    ...Object.entries(PINGS).map(([k, label]) => h("option", { value: k, selected: k === draft.kind }, label)));
  const text = h("textarea", { rows: "3", maxlength: "300", placeholder: "Bijv. Iemand in deze kamer liegt.", input: () => { draft.text = text.value; } });
  text.value = draft.text;
  const at = h("input", { type: "datetime-local", value: draft.at, input: () => { draft.at = at.value; } });
  const times = h("input", { type: "number", value: draft.times, min: 0, max: 20, required: true, inputmode: "numeric", input: () => { draft.times = times.value; } });
  const minutes = h("input", { type: "number", value: draft.minutes, min: 5, max: 1440, required: true, inputmode: "numeric", input: () => { draft.minutes = minutes.value; } });
  const ready = () => {
    text.setCustomValidity(draft.kind !== "text" || text.value.trim() ? "" : "Schrijf eerst een bericht.");
    return text.reportValidity() && times.reportValidity() && minutes.reportValidity();
  };
  const day = (t: number) => new Date(t).toLocaleString("nl-NL", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const name = (p: { kind: keyof typeof PINGS; text: string }) => (p.kind === "text" ? p.text : PINGS[p.kind]);
  const later = g.pings.filter((p) => !p.sent);
  const sent = g.pings.filter((p) => p.sent).reverse().slice(0, 5);
  return h("section", { class: "panel" }, h("h2", {}, "Ping iedereen"),
    h("p", { class: "small" }, `${reachable} van de ${present.length} spelers ${reachable === 1 ? "heeft" : "hebben"} meldingen aan. De rest ziet het op de spelpagina.`),
    h("label", {}, "Wat stuur je", kind),
    draft.kind === "text" && h("label", {}, "Bericht", text),
    h("div", { class: "inline" }, h("label", {}, "Herhaal zoveel keer", times), h("label", {}, "Om de zoveel minuten", minutes)),
    confirmButton("Stuur nu naar iedereen", "Zeker weten?", () => { if (ready()) void sendPing(null); }, ""),
    h("label", {}, "Of op een vast tijdstip", at),
    h("button", { type: "button", class: "quiet", click: () => {
      if (!ready()) return;
      at.setCustomValidity(at.value ? "" : "Kies een tijdstip.");
      if (at.reportValidity()) void sendPing(new Date(at.value).getTime());
    } }, "Zet klaar"),
    later.length > 0 && h("h3", {}, "Staat klaar"),
    later.length > 0 && h("ul", { class: "log" }, ...later.map((p) => h("li", {}, h("time", {}, day(p.at)), " ", name(p),
      p.repeat && p.repeat.left > 0 && h("span", { class: "small" }, ` (daarna nog ${p.repeat.left} keer, om de ${p.repeat.minutes} minuten)`), " ",
      confirmButton("Verwijder", "Zeker weten?", () => void act("deletePing", { id: p.id }), "small-button quiet")))),
    sent.length > 0 && h("h3", {}, "Verstuurd"),
    sent.length > 0 && h("ul", { class: "log" }, ...sent.map((p) => h("li", {}, h("time", {}, day(p.at)), " ", name(p),
      h("span", { class: "small" }, ` (${p.waiting > 0 ? "wordt verstuurd" : `${p.reached} ${p.reached === 1 ? "telefoon" : "telefoons"}${p.failed > 0 ? `, ${p.failed} mislukt` : ""}`})`)))));
}

function gameTab(v: AdminView): (HTMLElement | false | null)[] {
  // Eén pas blijft vrij voor jezelf
  const passes = v.cards.filter((c) => c.kind === "pass").length;
  const testers = numberInput(Math.min(4, Math.max(1, passes - 1)), 1, 4);
  const g = v.game;
  const hint = numberInput(g?.hintMinutes ?? 10, 1, 240);
  const newGame = () => { if (hint.reportValidity()) void act("newGame", { hintMinutes: Number(hint.value) }); };
  const secretsWithoutPlace = v.cards.filter((c) => c.kind === "secret" && !c.place).length;
  return [
    g && h("section", { class: "panel" },
      h("h2", {}, g.talk ? "De dossiers zijn open" : "Het spel loopt"),
      h("p", {}, g.talk ? "Iedereen mag alles laten zien. Scannen kan gewoon nog."
        : g.wave === 0 ? "Alles is al te ontdekken. De eerste missie komt met je eerste missieping."
        : `Iedereen heeft ${g.wave === 1 ? "1 missie" : `${g.wave} missies`} gekregen. Wie later komt, krijgt er meteen een.`),
      passesShort(v) > 0 && h("p", { class: "hint" }, `${passesShort(v) === 1 ? "1 gast kan" : `${passesShort(v)} gasten kunnen`} geen pas pakken. Maak er bij Kaartjes een paar bij.`),
      secretsWithoutPlace > 0 && h("p", { class: "hint" }, "Vul bij de geheime kaarten een raadsel in, anders komen ze niet in missies en hints voor."),
      g.talk ? h("button", { type: "button", class: "quiet", click: () => void act("setTalk", { talk: false }) }, "Sluit de dossiers weer")
        : confirmButton("Open de dossiers om na te praten", "Geplande pings vervallen. Zeker?", () => void act("setTalk", { talk: true }))),
    g && pingsPanel(g),
    g && h("section", { class: "panel" }, h("h2", {}, `${g.players.length} spelers`),
      g.players.length === 0 && h("p", {}, "Laat iedereen de gamekaart scannen."),
      h("ul", { class: "players" }, ...g.players.map((p) => h("li", {},
        h("details", {},
          h("summary", {}, h("strong", {}, p.name),
            h("span", { class: "small" }, [!p.present && "afgemeld", !p.hasPass && "geen pas", !p.reachable && "geen meldingen"].filter(Boolean).map((t) => `, ${t}`).join(""))),
          h("p", {}, "Herstelcode: ", h("strong", {}, p.recovery)),
          h("label", { class: "check" },
            h("input", { type: "checkbox", checked: p.knowsPlaces, change: (e) => void act("setKnowsPlaces", { id: p.id, value: (e.target as HTMLInputElement).checked }) }),
            "Kent de verstopplekken, dus liever geen zoekmissie"),
          h("div", { class: "buttons" },
            h("button", { type: "button", class: "quiet", click: () => void act("setPresent", { id: p.id, present: !p.present }) }, p.present ? "Meld af" : "Doet weer mee"),
            confirmButton("Maak kaartjes vrij", "Afmelden en vrijgeven?", () => void act("releaseCards", { id: p.id })))))))),
    !!g && h("form", { class: "panel", submit: (e) => { e.preventDefault(); void testAlone(Number(testers.value)); } },
      h("h2", {}, "Testen met één telefoon"),
      h("p", {}, "Voegt testspelers toe, naast jezelf. Op de spelpagina wissel je bovenaan van speler en kun je kaartjes ook zonder kaartje scannen."),
      h("p", { class: "small" }, "Begin een nieuw spel voordat je met echte gasten speelt."),
      h("label", {}, "Aantal testspelers", testers),
      h("button", { type: "submit", class: "quiet" }, "Test met één telefoon")),
    h("section", { class: "panel" }, h("h2", {}, "Nieuw spel"),
      h("label", {}, "Extra hint bij een missie na zoveel minuten", hint),
      g ? confirmButton("Begin een nieuw spel", "Alle spelers en dossiers wissen?", newGame)
        : h("button", { type: "button", click: newGame }, "Begin het spel")),
  ];
}

// ---------- events ----------

const STEP: Record<StepKind, string> = { watch: "Opletten wie er komt", go: "Naar een plek gaan en scannen", note: "Alleen een bericht" };
const STEP_SHORT: Record<StepKind, string> = { watch: "opletten", go: "scannen", note: "bericht" };
const STATE: Record<RunStep["state"], string> = { wait: "komt nog", open: "bezig", done: "gelukt", failed: "mislukt", skipped: "vervallen" };
const freshStep = (role: number): EventStep => ({ role, kind: role === 1 ? "watch" : "go", start: "time", wait: role === 1 ? 0 : 1, place: "?1", minutes: role === 1 ? 7 : 5, text: "" });
/** Het event dat nu openstaat om te schrijven; blijft staan als bewaren mislukt */
let editing: { id: string | null; name: string; steps: EventStep[] } | null = null;

function stepForm(v: AdminView, s: EventStep, i: number): HTMLElement {
  const steps = editing!.steps;
  const choose = <T extends string>(value: T, options: [T, string][], set: (v: T) => void, redraw = false) => {
    const el = h("select", { change: () => { set(el.value as T); if (redraw) render(); } },
      ...options.map(([k, label]) => h("option", { value: k, selected: k === value }, label)));
    return el;
  };
  const whole = (value: number, min: number, set: (n: number) => void) => {
    const el = numberInput(value, min, 120);
    el.addEventListener("input", () => set(Number(el.value)));
    return el;
  };
  const people: [string, string][] = [1, 2, 3, 4].map((n) => [String(n), `Speler ${n}`]);
  if (s.kind === "note") people.unshift(["0", "Iedereen"]);
  const places: [string, string][] = [["?1", "Een willekeurige locatie"], ["?2", "Een andere willekeurige locatie"],
    ...v.cards.filter((c) => c.kind === "place" || (s.kind === "go" && c.kind === "secret")).map((c): [string, string] => [c.code, cardName(c)])];
  // Een plek die niet meer bestaat of niet bij deze keuze past
  if (s.kind !== "note" && !places.some(([k]) => k === s.place)) s.place = "?1";
  const text = h("textarea", { rows: "4", maxlength: "300", required: true, placeholder: "Bijv. Breng iets naar {plek}. Er kijkt iemand mee.", input: () => { s.text = text.value; } });
  text.value = s.text;
  return h("fieldset", {}, h("legend", {}, `Stap ${i + 1}`),
    h("label", {}, "Wat gebeurt er", choose(s.kind, Object.entries(STEP) as [StepKind, string][], (k) => {
      s.kind = k;
      if (k !== "note") { s.role ||= 1; s.minutes ||= 5; }
    }, true)),
    h("label", {}, "Voor wie", choose(String(s.role), people, (n) => { s.role = Number(n); })),
    s.kind !== "note" && h("label", {}, "Waar", choose(s.place, places, (p) => { s.place = p; })),
    i > 0 && h("label", {}, "Begint", choose(s.start, [["time", "Na het begin van de vorige stap"], ["done", "Als de vorige stap gelukt is"]], (k) => { s.start = k; })),
    h("div", { class: "inline" },
      h("label", {}, "Wacht eerst (minuten)", whole(s.wait, 0, (n) => { s.wait = n; })),
      s.kind !== "note" && h("label", {}, "Tijd ervoor (minuten)", whole(s.minutes, 1, (n) => { s.minutes = n; }))),
    h("label", {}, "Wat krijgt deze speler te lezen", text),
    steps.length > 1 && h("button", { type: "button", class: "small-button quiet", click: () => { steps.splice(i, 1); render(); } }, "Haal deze stap weg"));
}

function eventForm(v: AdminView): HTMLElement {
  const e = editing!;
  const name = h("input", { value: e.name, maxlength: "40", required: true, input: () => { e.name = name.value; } });
  return h("form", { class: "panel", submit: async (ev) => {
    ev.preventDefault();
    if (!(await act("saveEvent", { ...e }))) return scrollTo({ top: 0 });
    editing = null;
    render();
  } }, h("h2", {}, e.id ? "Event aanpassen" : "Nieuw event"),
    h("p", { class: "small" }, "Het spel kiest bij elke start wie speler 1, 2, 3 en 4 zijn. In de tekst wordt {plek} de locatie, {minuten} de tijd en {speler2} de naam van speler 2."),
    h("label", {}, "Naam, alleen voor jou", name),
    ...e.steps.map((s, i) => stepForm(v, s, i)),
    e.steps.length < 8 && h("button", { type: "button", class: "quiet", click: () => { e.steps.push(freshStep(2)); render(); } }, "Nog een stap"),
    h("button", { type: "submit" }, "Bewaar het event"),
    h("button", { type: "button", class: "quiet", click: () => { editing = null; render(); } }, "Sluit zonder bewaren"));
}

function eventsTab(v: AdminView): (HTMLElement | false | null)[] {
  if (editing) return [eventForm(v)];
  const present = v.game?.players.filter((p) => p.present).length ?? 0;
  return [
    h("section", { class: "panel" }, h("h2", {}, "Events"),
      h("p", {}, "Een event is een korte reeks opdrachten die op elkaar aansluiten. De een moet iets doen, de ander moet zien wie het was. Jij start het, het spel kiest de spelers."),
      !v.game && h("p", { class: "hint" }, "Begin eerst een spel bij Spel. Schrijven kan nu al."),
      h("div", { class: "buttons" },
        h("button", { type: "button", class: "quiet", click: () => { editing = { id: null, name: "", steps: [freshStep(1), freshStep(2)] }; render(); } }, "Schrijf een event"),
        h("button", { type: "button", class: "quiet", click: () => void act("addEventExamples") }, "Zet voorbeelden klaar"))),
    v.runs.length > 0 && h("section", { class: "panel" }, h("h2", {}, "Gestart"),
      h("p", { class: "small" }, "Wie wat doet, staat hier niet. Zo kun je zelf meespelen."),
      h("ul", { class: "log" }, ...v.runs.map((r) => h("li", {}, h("time", {}, clock(r.startedAt)), " ", h("strong", {}, r.name),
        h("ol", {}, ...r.steps.map((s) => h("li", {}, `${STEP_SHORT[s.kind]}: ${STATE[s.state]}`))),
        r.running && confirmButton("Stop dit event", "Zeker weten?", () => void act("stopRun", { id: r.id }), "small-button quiet"))))),
    v.events.length > 0 && h("ul", { class: "cards" }, ...v.events.map((e) => h("li", { class: "card-row" },
      h("div", { class: "row" }, h("strong", {}, e.name),
        h("span", { class: "small" }, `${e.steps.length} ${e.steps.length === 1 ? "stap" : "stappen"}, vanaf ${e.players} spelers`)),
      v.game && present < e.players ? h("p", { class: "small" }, `Er zijn nu ${present} spelers.`)
        : !!v.game && confirmButton("Start", "Nu starten?", () => void act("startEvent", { id: e.id }), ""),
      h("div", { class: "buttons" },
        h("button", { type: "button", class: "small-button quiet", click: () => { editing = structuredClone({ id: e.id, name: e.name, steps: e.steps }); render(); scrollTo({ top: 0 }); } }, "Pas aan"),
        confirmButton("Verwijder", "Zeker weten?", () => void act("deleteEvent", { id: e.id }), "small-button quiet"))))),
  ];
}

/** Nog niet bewaarde teksten, zodat een mislukte poging niets kwijtmaakt */
let story: Partial<Record<TextKey, string>> = {};

function storyTab(v: AdminView): HTMLElement[] {
  const field = (k: TextKey) => {
    const lines = "lines" in TEXTS[k];
    const el = h("textarea", { rows: lines ? "6" : k === "sender" || k === "title" ? "1" : "3", input: () => { story[k] = el.value; } });
    el.value = story[k] ?? v.texts[k];
    return h("label", {}, TEXTS[k].label, el);
  };
  return [h("form", { class: "panel", submit: async (e) => {
    e.preventDefault();
    if (!(await act("setTexts", { texts: story }))) return;
    story = {};
    render();
  } }, h("h2", {}, "Het verhaal"),
    h("p", {}, "Alles hier kun je op elk moment veranderen, ook midden op de avond. Een andere afzender geldt vanaf de volgende missie; wat al ondertekend is, blijft zo."),
    h("p", { class: "small" }, "Maak een veld leeg om de oude tekst terug te krijgen. {naam} wordt vervangen door een naam. De tekst van een locatie of een verstopt kaartje vul je in bij Kaartjes."),
    ...TEXT_KEYS.map(field),
    h("button", { type: "submit" }, "Bewaar het verhaal"))];
}

function render() {
  const parts: (HTMLElement | false | null)[] = [];
  if (error) parts.push(h("p", { class: "message bad", role: "status" }, error));
  if (!view) parts.push(login());
  else {
    const tabButton = (id: typeof tab, label: string) =>
      h("button", { type: "button", "aria-pressed": tab === id ? "true" : "false", click: () => { tab = id; render(); } }, label);
    parts.push(h("nav", {}, tabButton("cards", "Kaartjes"), tabButton("game", "Spel"), tabButton("events", "Events"), tabButton("story", "Verhaal")));
    parts.push(...(tab === "cards" ? cardsTab(view) : tab === "game" ? gameTab(view) : tab === "events" ? eventsTab(view) : storyTab(view)));
  }
  $("#app").replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
}

showVersion();
if (token()) void act("state");
else render();
// Spelerslijst bijhouden, maar niet terwijl iemand iets open heeft of invult
setInterval(() => {
  const open = document.querySelector("#app details[open], dialog[open]") || document.activeElement?.matches("input, select, textarea");
  if (view && (tab === "game" || (tab === "events" && !editing)) && !document.hidden && !open) void act("state");
}, 15_000);
