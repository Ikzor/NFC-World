// De spelpagina. Staat op de telefoon van een speler, en ook in beheer als je iemand overneemt.
import type { AskView, CardView, MeView, PlayerResponse, QuestStatus, QuestView, Trace, Visitor } from "../game/views";
import { ApiError, clock, confirmButton, dayAndTime, h, post, some, VERSION } from "./dom";
import { nfcAllowed, nfcSupported, readTags } from "./nfc";
import { iphoneNote, isInstalled, notifyPanel, notifyState, subscribe } from "./notify";

const TOKEN = "nfcworld.speler";
export const codeIn = (path: string) => path.match(/^\/k\/([a-z0-9]+)$/)?.[1] ?? null;

let root: HTMLElement;
let main: HTMLElement;
/** De beheerder speelt als deze speler, met de sleutel van beheer */
let as: string | null = null;
let adminToken: string | null = null;
/** Er is iets gebeurd, dus beheer kan verversen */
let changed = () => {};

let cardCode: string | null = null;
let me: MeView | null = null;
let card: CardView | null = null;
let message: { text: string; bad: boolean } | null = null;
let busy = false;
let shown = "";
let menuOpen = false;
type Tab = "here" | "tasks" | "me";
let tab: Tab = "tasks";
/** Het item waar je op tikte, en of je alle berichten ziet */
let picked: string | null = null;
let older = false;
let scanning = false;
let pushKey = "";
let texts: PlayerResponse["texts"] | null = null;
/** De opdracht die nu groot in beeld staat, als de speler er zelf een koos */
let chosen: string | null = null;
/** De volgende keer staat de nieuwste opdracht groot */
let newest = false;
export const showNewest = () => { newest = true; };
/** Voor welke speler deze telefoon nu is aangemeld */
let pushedFor: string | null = null;
/** Gescand terwijl er nog een verzoek liep */
let pendingScan: string | null = null;
let lastScan = { code: "", at: 0 };

const token = () => (as ? adminToken : localStorage.getItem(TOKEN));

async function call(action: string, body: object = {}, keepCard = false) {
  if (busy) return;
  busy = true;
  const who = as;
  let stale = false;
  try {
    const r = await post<PlayerResponse>(action, token(), body, as);
    // Intussen een ander overgenomen
    stale = who !== as;
    if (stale) return;
    if (r.token && !as) localStorage.setItem(TOKEN, r.token);
    // Wat je net zelf losmaakte, wil je meteen lezen
    const known = me?.quests.map((q) => q.id);
    chosen = (known && r.me?.quests.find((q) => !known.includes(q.id))?.id) ?? chosen;
    me = r.me;
    pushKey = r.pushKey;
    texts = r.texts;
    if (as && !me) throw new Error("Deze speler bestaat niet meer.");
    if (!keepCard) {
      card = r.card;
      if (card && card.kind !== "game") goTo("here");
      else if (tab === "here") goTo("tasks");
    }
    message = r.message ? { text: r.message, bad: false } : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401 && !as) localStorage.removeItem(TOKEN);
    message = { text: e instanceof Error ? e.message : String(e), bad: true };
  } finally {
    busy = false;
    if (stale) void call("me");
  }
  render();
  changed();
  nextScan();
  void keepNotified();
}

/** Meldt deze telefoon aan voor meldingen, ook opnieuw na een nieuw spel */
async function keepNotified(byHand = false) {
  const who = token();
  if (as || !me || !who || who === pushedFor || notifyState() !== "on") return;
  pushedFor = who;
  try {
    await post<PlayerResponse>("push", who, await subscribe(pushKey));
  } catch (e) {
    pushedFor = null;
    if (byHand) fail(e instanceof ApiError ? e.message : "Meldingen aanzetten lukt niet in deze browser. Berichten komen wel op deze pagina.");
  }
}

async function enableNotifications() {
  await Notification.requestPermission();
  render();
  await keepNotified(true);
}

/** Legt het gescande kaartje weg: terug naar het gewone scherm */
function closeCard() {
  card = message = null;
  forget();
  goTo("tasks");
  render();
  top();
}
/** Van tabblad wisselen klapt alles weer dicht, tegen meekijkers */
function goTo(next: Tab) {
  if (next === tab) return;
  tab = next;
  picked = null;
  older = false;
}
let forget = () => { history.replaceState(null, "", `/${location.hash}`); };

/** Zo laat herladen hetzelfde kaartje zien. In beheer verandert het adres niet. */
let remember = (code: string) => { history.replaceState(null, "", `/k/${code}${location.hash}`); };

function nextScan() {
  if (!pendingScan || busy) return;
  cardCode = pendingScan;
  pendingScan = null;
  remember(cardCode);
  card = null;
  menuOpen = false;
  void call("scan", { code: cardCode }).then(top);
}
const top = () => { root.scrollTo({ top: 0 }); if (root === document.body) scrollTo({ top: 0 }); };

/** Alsof het kaartje tegen de telefoon wordt gehouden */
export function scanCode(code: string) {
  pendingScan = code;
  nextScan();
}

function fail(text: string) {
  message = { text, bad: true };
  render();
}

function onTag(url: string | null) {
  let code: string | null = null;
  try {
    code = url && codeIn(new URL(url).pathname);
  } catch { /* geen geldig webadres */ }
  if (!code) return fail("Dit kaartje hoort niet bij het spel.");
  // Een kaartje dat even blijft liggen, telt als één scan
  const repeat = code === lastScan.code && Date.now() - lastScan.at < 3000;
  lastScan = { code, at: Date.now() };
  if (repeat) return;
  navigator.vibrate?.(60);
  pendingScan = code;
  nextScan();
}

/** Leest kaartjes in deze pagina, zodat Android er geen nieuwe tab voor opent. */
async function startScanning(byHand: boolean) {
  if (scanning) return;
  scanning = true;
  try {
    await readTags(new AbortController().signal, (t) => onTag(t.url), () => fail("Dit kaartje is niet te lezen. Hou het iets langer stil."));
  } catch (e) {
    scanning = false;
    // Automatisch starten mag stil mislukken; dan blijft de knop staan
    if (byHand) return fail(e instanceof Error ? e.message : String(e));
  }
  render();
}

/** Stil verversen; laat een half ingevuld veld met rust. */
export async function refresh() {
  if (busy || document.hidden || !token() || !me) return;
  if (root.contains(document.activeElement) && document.activeElement?.matches("select")) return;
  if (root.querySelector("select[data-touched]")) return;
  if ([...root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].some((i) => i.value !== "")) return;
  busy = true;
  const who = as;
  try {
    const r = await post<PlayerResponse>("me", token(), {}, as);
    if (who === as) {
      texts = r.texts;
      if (!r.me) card = null;
      me = r.me;
      if (newest) { chosen = me?.quests[0]?.id ?? null; card = message = null; menuOpen = false; goTo("tasks"); }
      newest = false;
      render();
    }
  } catch {
    // Volgende keer beter; de speler hoeft hier niets mee
  } finally {
    busy = false;
  }
  if (who !== as) return void call("me");
  nextScan();
}

function form(label: string, button: string, attrs: Record<string, string>, submit: (value: string) => void) {
  const input = h("input", { required: true, autocomplete: "off", ...attrs });
  return h("form", { submit: (e) => { e.preventDefault(); submit(input.value); } },
    h("label", {}, label, input), h("button", { type: "submit" }, button));
}

const factList = (facts: { label: string; value: string }[]) =>
  h("dl", {}, ...facts.flatMap((f) => [h("dt", {}, f.label), h("dd", {}, f.value)]));

// ---------- niet aangemeld ----------

function welcome(): (HTMLElement | false)[] {
  const joinable = card?.kind === "game";
  return [
    h("section", { class: "hero" },
      h("h1", {}, texts?.title ?? ""),
      h("p", {}, joinable
        ? texts?.intro ?? ""
        : "Scan de gamekaart bij de deur om mee te spelen."),
      joinable && form("Je naam", "Meld je aan", { name: "naam", maxlength: "20" }, (name) => void call("join", { code: cardCode, name }, true))),
    !joinable && !as && iphoneNote(null),
    h("details", { class: "panel", open: isInstalled() },
      h("summary", {}, "Ik deed al mee"),
      form("Herstelcode", "Ga verder", { name: "herstelcode", maxlength: "10", autocapitalize: "characters" },
        (recovery) => void call("recover", { recovery }, true))),
  ];
}

// ---------- gescand kaartje ----------

const atPlace = (body: object) => void call("place", { code: cardCode, ...body });
const chips = (n: number) => (n === 1 ? "1 fiche" : `${n} fiches`);

/** De bezoekerslijst en je eigen spoor; gelijk op elke locatie */
function traces(visitors: Visitor[], trace: Trace): HTMLElement {
  return h("div", { class: "traces" },
    h("h3", {}, "Wie was hier"),
    visitors.length > 0
      ? h("ul", { class: "log" }, ...visitors.map((v) => h("li", {}, h("time", {}, clock(v.at)), " ", h("strong", {}, v.name))))
      : h("p", {}, "Nog niemand, of iemand die zijn spoor heeft gewist."),
    trace === "wiped"
      ? h("p", { class: "small" }, "Jouw spoor is hier gewist.")
      : h("p", { class: "small" }, trace === "disguised" ? "Jij staat er met een valse codenaam bij." : "Jouw codenaam staat er nu ook bij."),
    trace !== "wiped" && confirmButton("Wis mijn spoor (1 fiche)", "Zeker weten? Kost 1 fiche", () => atPlace({ what: "wipe" })));
}

function placePanel(c: Extract<CardView, { kind: "place" }>): HTMLElement {
  const body: (Node | string | null | false)[] = [h("p", {}, c.text)];
  if (!c.active) return h("section", { class: "panel scan" }, h("h2", {}, c.name), ...body.filter((b): b is Node => !!b),
    h("p", { class: "small" }, "Deze locatie is nu dicht."));
  body.unshift(...c.notices.map((n) => h("p", { class: "hint" }, n)));
  const button = (label: string, click: () => void, cls = "") => h("button", { type: "button", class: cls, click }, label);

  for (const o of c.offers) body.push(o.againAt || o.gone
    ? h("p", { class: "small" }, `${o.label}: ${o.againAt ? `kan om ${clock(o.againAt)} weer` : "heb je al gedaan"}.`)
    : button(o.cost > 0 ? `${o.label} (${chips(o.cost)})` : o.label, () => atPlace({ what: "use", offer: o.id })));
  const { peek } = c;
  if (peek && peek.places.length > 0) {
    const where = h("select", {}, ...peek.places.map((p) => h("option", { value: p.code }, p.name)));
    body.push(h("label", {}, "Vraag wie ergens anders was", where),
      button(peek.cost > 0 ? `Vraag het (${chips(peek.cost)})` : "Vraag het", () => atPlace({ what: "peek", place: where.value }), "quiet"));
  }
  if (c.gamble) body.push(c.gamble.againAt
    ? h("p", { class: "small" }, `Je mag om ${clock(c.gamble.againAt)} weer.`)
    : h("div", { class: "answers" },
      button("Pak een gratis fiche", () => atPlace({ what: "collect" })),
      button("Zet 1 fiche op rood", () => atPlace({ what: "bet", color: "rood" }), "quiet"),
      button("Zet 1 fiche op zwart", () => atPlace({ what: "bet", color: "zwart" }), "quiet")));
  if (c.busy) body.push(h("ul", {}, ...c.busy.map((b) =>
    h("li", {}, `${b.name}: ${b.count === 1 ? "1 bezoeker" : `${b.count} bezoekers`}`))));
  if (c.lockers) body.push(
    button("Bekijk mijn kluisje", () => { 
      card = message = null;
      goTo("me");
      render();
      const mine = root.querySelector<HTMLDetailsElement>("#identity");
      if (mine) mine.open = true;
      mine?.scrollIntoView();
    }),
    h("h3", {}, "Of breek in bij"),
    c.lockers.length === 0 ? h("p", {}, "Er zijn nog geen andere spelers.")
      : h("div", { class: "answers" }, ...c.lockers.map((p) => button(p.name, () => void call("locker", { code: cardCode, target: p.id }), "quiet"))));
  if (c.book) {
    const text = h("textarea", { rows: "4", maxlength: "500", required: true });
    body.push(
      h("form", { submit: (e) => { e.preventDefault(); void call("book", { code: cardCode, text: text.value }); } },
        h("label", {}, "Jouw berichtje", text), h("button", { type: "submit" }, "Schrijf in het gastenboek")),
      ...c.book.map((b) => h("p", { class: "note" }, h("strong", {}, b.name), " ", h("small", {}, dayAndTime(b.at)), "\n", b.text)));
  }
  if (c.trace) body.push(traces(c.visitors, c.trace));
  return h("section", { class: "panel scan" }, h("h2", {}, c.name), ...body.filter((b): b is Node | string => !!b));
}

const notice = (text: string) => h("p", { class: "hint" }, text);

function closable(panel: HTMLElement | null) {
  panel?.insertBefore(h("button", { type: "button", class: "small-button quiet close", click: closeCard }, "Sluit"), panel.firstChild);
  return panel;
}

function cardPanel(c: CardView): HTMLElement | null {
  const panel = (title: string, ...body: (Node | string | null | false)[]) =>
    h("section", { class: "panel scan" }, h("h2", {}, title), ...body);
  const wait = (t: number) => h("p", {}, `Je kunt het om ${clock(t)} weer proberen.`);

  switch (c.kind) {
    case "game": return null;
    case "ownPass": return panel("Dit is jouw pas", h("p", {}, "Laat hem alleen scannen door wie je juiste codenaam noemt."));
    case "door": return c.present
      ? panel("Ga je naar huis?",
        h("p", {}, "Meld je hier af. Je pas komt vrij en je krijgt geen nieuwe opdrachten."),
        h("button", { type: "button", click: () => void call("leave", { code: cardCode }) }, "Ja, meld me af"),
        h("p", { class: "small" }, "Alleen even naar buiten? Dan hoef je niets te doen."))
      : panel("Tot de volgende keer", h("p", {}, "Je bent afgemeld. Blijf je toch nog even, tik dan hieronder op “Ik doe weer mee” en pak een vrije pas."));
    case "unclaimed": return panel(`Vrije pas, nummer ${c.number}`,
      c.alreadyHasOne
        ? h("p", {}, "Je hebt al een pas. Deze is voor iemand anders.")
        : h("button", { type: "button", click: () => void call("claim", { code: cardCode }) }, "Maak dit mijn pas"));
    case "pass":
      return panel(`De pas van ${c.owner}`,
        ...c.notices.map(notice),
        c.met ? h("p", {}, "Jullie kennen elkaar al.")
          : c.blockedUntil ? wait(c.blockedUntil)
          : form("Welke codenaam noemde je?", "Haal de informatie op", { name: "codenaam", maxlength: "40" },
            (codename) => void call("pass", { code: cardCode, codename })));
    case "place": return placePanel(c);
    case "prop": return panel(c.name, ...c.notices.map(notice), c.notices.length === 0 && h("p", {}, c.story ?? "Er gebeurt niets. Nog niet."), c.notices.length > 0 && c.story && h("p", {}, c.story));
    case "locker": {
      const back = h("button", { type: "button", class: "quiet", click: () => void call("scan", { code: cardCode }) }, "Terug naar de kluisjes");
      if (c.codename) return panel(`Het kluisje van ${c.owner}`, h("p", {}, "Er ligt een kaartje in met de codenaam:"), h("p", { class: "codename" }, c.codename), back);
      return panel(`Het kluisje van ${c.owner}`,
        ...(c.blockedUntil ? [wait(c.blockedUntil)] : [
          h("p", {}, c.question),
          h("p", { class: "small" }, "Een fout antwoord verraadt je. Weet je het niet, loop dan rustig weg."),
          h("div", { class: "answers" }, ...c.options.map((answer) =>
            h("button", { type: "button", class: "quiet", click: () => void call("crack", { code: cardCode, target: c.id, answer }) }, answer))),
        ]),
        c.canPick && h("button", { type: "button", click: () => void call("crack", { code: cardCode, target: c.id, picklock: true }) }, "Gebruik je loper"),
        back);
    }
    case "secret": return panel(c.first ? "Geheime kaart gevonden" : "Geheime kaart", ...c.notices.map(notice), c.story && h("p", { class: "hint story" }, c.story), h("p", {}, c.found));
  }
}

// ---------- opdrachten ----------

const STATUS: Record<QuestStatus, string> = {
  new: "Nieuw", busy: "Bezig", waiting: "Even wachten", late: "Bijna te laat", done: "Klaar", failed: "Mislukt", dropped: "Weggegooid", closed: "Vervallen",
};
const bar = (q: QuestView) => [h("h2", {}, q.title), h("span", { class: "status" }, q.ask.kind === "read" && q.status === "busy" ? "Nieuw" : STATUS[q.status])];

const left = (until: number) => {
  const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function askBody(q: QuestView, ask: AskView): (Node | false)[] {
  const send = (answer: string) => void call("answer", { id: q.id, answer }, true);
  const question = "question" in ask && ask.question ? h("h3", {}, ask.question) : false;
  switch (ask.kind) {
    case "read": return [h("button", { type: "button", click: () => void call("drop", { id: q.id }, true) }, "Gelezen")];
    case "scan": return ask.spot ? [h("p", { class: "hint" }, "Scan ", h("strong", {}, ask.spot), ".")]
      : ask.own ? [h("p", { class: "hint" }, "Laat je ID-kaart scannen.")] : [];
    case "choice": return [question, h("div", { class: "answers" }, ...ask.options.map((o) => ask.options.length === 1 ? h("button", { type: "button", click: () => send(o.id) }, o.text) : confirmButton(o.text, "Zeker weten?", () => send(o.id), "")))];
    case "typed": {
      const input = h("input", { required: true, autocomplete: "off", maxlength: "60", ...(ask.digits ? { inputmode: "numeric" } : {}) });
      return [h("form", { submit: (e) => { e.preventDefault(); send(input.value); } }, h("label", {}, ask.question, input), h("button", { type: "submit" }, "Klaar"))];
    }
    case "who": {
      const who = h("select", { required: true }, h("option", { value: "" }, "Kies een naam"), ...ask.people.map((p) => h("option", { value: p.id }, p.name)));
      return [h("form", { submit: (e) => { e.preventDefault(); send(who.value); } }, h("label", {}, ask.question, who), h("button", { type: "submit" }, "Geef deze naam door"))];
    }
  }
}

function questBig(q: QuestView): HTMLElement {
  return h("section", { class: "panel mission" }, h("div", { class: `bar ${q.status}` }, ...bar(q)),
    h("p", { class: "story" }, q.text),
    q.needs.length > 0 && h("ul", { class: "needs" }, ...q.needs.map((n) => h("li", {}, `${n.ok ? "✓" : "✗"} ${n.name}`))),
    ...askBody(q, q.ask),
    h("p", { class: "small" }, some<string>(q.from, q.until !== null && !q.clock && `tot ${clock(q.until)}`,
      q.left !== null && (q.left === 1 ? "1 poging" : `${q.left} pogingen`)).join(" · ")),
    q.ask.kind !== "read" && confirmButton("Gooi weg", "Zeker weten? Dit telt als mislukt", () => void call("drop", { id: q.id }, true)));
}

/** Eén opdracht groot, de rest als balk. Een lopende klok gaat voor, daarna de nieuwste. */
function quests(v: MeView): HTMLElement[] {
  if (!v.present) return [h("section", { class: "panel" }, h("h2", {}, "Je bent afgemeld"),
    h("button", { type: "button", click: () => void call("present", { present: true }) }, "Ik doe weer mee"))];
  const big = v.quests.find((q) => q.id === chosen) ?? v.quests.find((q) => q.clock) ?? v.quests[0];
  if (!big) return [h("section", { class: "panel" }, h("p", {}, texts?.quiet ?? ""))];
  return [questBig(big), ...v.quests.filter((q) => q !== big).map((q) =>
    h("button", { type: "button", class: `bar closed-bar ${q.status}`, click: () => { chosen = q.id; render(); top(); } }, ...bar(q)))];
}

/** Grote klok voor een bom of een andere opdracht waarbij elke seconde telt */
const countdown = (v: MeView) => {
  const q = v.quests.filter((x) => x.clock && x.until !== null).sort((a, b) => a.until! - b.until!)[0];
  return q && h("div", { class: "countdown", role: "timer" }, h("strong", { "data-until": q.until! }, left(q.until!)), h("span", {}, q.title));
};

// ---------- eigen pagina ----------

const talkPanel = () => h("section", { class: "panel todo" }, h("h2", {}, "De dossiers zijn open"),
  h("p", {}, "Je mag nu alles aan elkaar laten zien."));

const scanControl = () => !as && nfcSupported() && !scanning
  && h("button", { type: "button", click: () => void startScanning(true) }, "Zet scannen aan");

function hereTab(): (HTMLElement | false | null)[] {
  return [card ? closable(cardPanel(card)) : h("section", { class: "panel" }, h("h2", {}, "Nog nergens"), h("p", {}, "Scan een kaart. Wat je daar kunt doen, staat dan hier.")), scanControl()];
}

function tasksTab(v: MeView): (HTMLElement | false | null)[] {
  return [
    scanControl(),
    v.talk && talkPanel(),
    ...quests(v),
    !as && iphoneNote(v),
    !as && notifyState() === "ask" && notifyPanel(v.recovery, v.reachable, () => void enableNotifications()),
    v.present && !v.hasPass && h("section", { class: "panel todo" }, h("h2", {}, "Pak een ID-kaart"),
      h("p", {}, "Scan bij de deur een vrije kaart.")),
  ];
}

const PER_ROW = 4;
type Carried = MeView["items"][number];
/** Plaatjes op een rij. Tik je er een aan, dan komt de uitleg direct onder die rij. */
function itemGrid(items: Carried[]): HTMLElement {
  const key = (i: Carried) => `${i.name}|${i.text}`;
  const at = items.findIndex((i) => key(i) === picked);
  const tiles: HTMLElement[] = items.map((i, n) => h("button", {
    type: "button", class: "item-tile", "aria-label": i.count > 1 ? `${i.name}, ${i.count} keer` : i.name, "aria-expanded": n === at ? "true" : "false",
    click: () => {
      picked = n === at ? null : key(i);
      render();
      root.querySelectorAll<HTMLElement>(".item-tile")[n]?.focus({ preventScroll: true });
      root.querySelector(".item-info")?.scrollIntoView({ block: "nearest" });
    },
  }, i.icon || "📦", i.count > 1 && h("b", {}, String(i.count))));
  const i = items[at];
  if (i) tiles.splice(Math.min(items.length, (Math.floor(at / PER_ROW) + 1) * PER_ROW), 0, h("div", { class: "item-info", role: "status" },
    h("h3", {}, i.name), i.text && h("p", { class: "story" }, i.text),
    i.use && h("p", { class: "story" }, h("strong", {}, "Wat kun je ermee? "), i.use)));
  return h("div", { class: "item-grid" }, ...tiles);
}

const SHOWN = 4;
/** Ingeklapt vak op Ik. De naam verraadt niets; een stipje zegt dat er iets nieuws in zit. */
function section(v: MeView, id: Part, title: string, ...body: (Node | false | null)[]): HTMLElement {
  const el = h("details", { class: `panel ${id}`, id, "data-key": id, toggle: () => {
    if (!el.open) return;
    see(v, id);
    el.querySelector(".dot")?.remove();
  } }, h("summary", {}, title, unseen(v, id) && dot()), ...body);
  return el;
}
function meTab(v: MeView): (HTMLElement | false | null)[] {
  const total = v.items.reduce((n, i) => n + i.count, 0);
  const messages = older ? v.messages : v.messages.slice(0, SHOWN);
  return [
    section(v, "items", `Spullen (${total})`, total > 0 ? itemGrid(v.items) : h("p", {}, "Je hebt niets op zak. Dat is verdacht.")),
    h("section", { class: "panel" }, h("h2", {}, "Berichten"),
      messages.length > 0 ? h("ul", { class: "log" }, ...messages.map((p) => h("li", {}, h("time", {}, clock(p.at)), " ", p.text, p.from && h("span", { class: "small" }, ` (${p.from})`))))
        : h("p", {}, "Nog geen berichten."),
      v.messages.length > SHOWN && h("button", { type: "button", class: "quiet", click: () => { older = !older; render(); } }, older ? "Alleen de laatste" : "Oudere berichten")),
    section(v, "file", "Dossier",
      v.known.length + v.notes.length === 0 ? h("p", {}, "Nog leeg. Verdacht leeg.") : h("ul", {},
        ...v.known.map((k) => h("li", {}, `${k.name} is `, h("strong", {}, k.codename), ".")),
        ...v.notes.map((n) => h("li", { class: "story" }, n)))),
    section(v, "identity", "Geheime identiteit",
      h("p", { class: "codename" }, v.codename),
      !!v.team && (v.team.text ? h("details", { id: "team" }, h("summary", {}, "Team: ", h("strong", {}, v.team.name)), h("p", { class: "story" }, v.team.text))
        : h("p", {}, "Team: ", h("strong", {}, v.team.name))),
      factList(v.cover),
      h("p", { class: "small" }, "Noemt iemand je codenaam? Dan laat je je ID-kaart scannen.")),
    h("details", { class: "panel" }, h("summary", {}, "Logboek"),
      h("ul", { class: "log" }, ...v.log.map((l) => h("li", {}, h("time", {}, clock(l.at)), " ", l.text)))),
  ];
}

// ---------- stipjes ----------

/** Waar iets nieuws in kan staan. me is het hele tabblad, de rest een vak daarop. */
type Part = "tasks" | "me" | "items" | "file" | "identity";
const SEEN = "nfcworld.gezien";
let seen: { who: string; parts: Partial<Record<Part, string>> } | null = null;

/** Kort kenmerk van wat er staat. Verandert het, dan is er nieuws. */
function mark(v: MeView, part: Part): string {
  const what = part === "tasks" ? [v.quests.map((q) => [q.id, q.text, q.status === "late"]), v.past.map((q) => [q.id, q.status])]
    : part === "items" ? v.items : part === "file" ? [v.known, v.notes] : part === "identity" ? v.team
    : [v.messages.map((m) => [m.at, m.text]), v.items, v.known, v.notes, v.team];
  let n = 7;
  for (const c of JSON.stringify(what)) n = (n * 31 + c.charCodeAt(0)) | 0;
  return n.toString(36);
}
/** Elke scan op een iPhone opent een nieuwe bladzijde, dus de telefoon onthoudt wat je al zag */
function loadSeen(v: MeView) {
  if (seen?.who === v.recovery) return;
  try {
    seen = as ? null : JSON.parse(localStorage.getItem(SEEN) ?? "null");
  } catch { seen = null; }
  if (seen?.who === v.recovery) return;
  seen = { who: v.recovery, parts: {} };
  for (const part of ["me", "items", "file", "identity"] as const) seen.parts[part] = mark(v, part);
}
const unseen = (v: MeView, part: Part) => seen?.parts[part] !== mark(v, part);
function see(v: MeView, part: Part) {
  if (!seen || !unseen(v, part)) return;
  seen.parts[part] = mark(v, part);
  if (!as) localStorage.setItem(SEEN, JSON.stringify(seen));
}
const dot = () => h("span", { class: "dot", role: "img", "aria-label": "Nieuw" });

const TABS: [Tab, string, string][] = [["here", "📍", "Hier"], ["tasks", "✉️", "Missies"], ["me", "🕵️", "Ik"]];
const tabBar = (v: MeView) => h("nav", { class: "tabs", "aria-label": "Tabbladen" }, ...TABS.map(([id, icon, name]) =>
  h("button", { type: "button", "aria-pressed": tab === id && !menuOpen ? "true" : "false", click: () => {
    message = null;
    menuOpen = false;
    goTo(id);
    render();
    top();
  } }, h("span", { "aria-hidden": "true" }, icon), name, id !== "here" && unseen(v, id) && dot())));

/** Alles wat je tijdens het spelen niet steeds hoeft te zien */
function menu(v: MeView): (HTMLElement | false | null)[] {
  return [
    h("button", { type: "button", click: () => showMenu(false) }, "Terug naar het spel"),
    h("details", { class: "panel" }, h("summary", {}, `Oude opdrachten (${v.past.length})`),
      ...v.past.map((q) => h("details", { class: "mission past" }, h("summary", { class: `bar ${q.status}` }, ...bar(q)), h("p", { class: "story" }, q.text)))),
    h("details", { class: "panel" }, h("summary", {}, `Op het feest (${v.guests.length})`), h("p", {}, v.guests.join(", "))),
    !as && (notifyState() === "on" ? h("p", { class: "small" }, "Meldingen staan aan.") : notifyPanel(v.recovery, v.reachable, () => void enableNotifications())),
    h("section", { class: "panel" }, h("h2", {}, "Herstelcode"),
      h("p", {}, "Andere telefoon? Vul daar deze code in: ", h("strong", {}, v.recovery)),
      v.present && confirmButton("Ik ga naar huis", "Zeker weten?", () => { menuOpen = false; void call("present", { present: false }); })),
    !as && h("p", { class: "small version" }, VERSION),
  ];
}

function showMenu(open: boolean) {
  menuOpen = open;
  render();
  top();
}

function render() {
  // Niet opnieuw tekenen als er niets veranderd is: scheelt springende knoppen
  const state = JSON.stringify([as, me, texts, card, message, scanning, menuOpen, chosen, tab, picked, older, !as && notifyState()]);
  if (state === shown) return;
  shown = state;
  if (!me) menuOpen = false;
  if (me) {
    loadSeen(me);
    if (tab !== "here" && !menuOpen) see(me, tab);
  }
  if (root === document.body) root.classList.toggle("playing", !!me);
  const keyOf = (d: HTMLElement) => d.dataset.key ?? d.querySelector("summary")!.textContent;
  // Alleen wat op hetzelfde tabblad openstond, blijft open
  const place = `${tab} ${menuOpen}`;
  const opened = new Set(main.dataset.place === place ? [...main.querySelectorAll<HTMLElement>("details[open]")].map(keyOf) : []);
  main.dataset.place = place;
  const parts = me ? menuOpen ? menu(me) : tab === "here" ? hereTab() : tab === "me" ? meTab(me) : tasksTab(me)
    : as ? [] : [...welcome(), card?.kind !== "game" && scanControl()];
  main.replaceChildren(...some<Node>(
    me && h("header", {}, h("span", {}, me.name), h("b", {}, me.chips !== null ? chips(me.chips) : ""),
      !menuOpen && h("button", { type: "button", class: "quiet", click: () => showMenu(true) }, "Menu")),
    me && countdown(me),
    message && h("p", { class: message.bad ? "message bad" : "message", role: "status" }, message.text), ...parts, me && tabBar(me)));
  for (const d of main.querySelectorAll("details")) if (opened.has(keyOf(d))) d.open = true;
}

function boot(el: HTMLElement) {
  root = el;
  main = h("main", { class: "game" });
  root.insertBefore(main, root.firstChild);
  root.addEventListener("change", (e) => { if (e.target instanceof HTMLSelectElement) e.target.dataset.touched = ""; });
  setInterval(() => {
    for (const el of main.querySelectorAll<HTMLElement>("[data-until]")) {
      const until = Number(el.dataset.until);
      el.textContent = left(until);
      // De server sluit de opdracht; even later staat dat hier
      if (Date.now() > until + 1000 && Date.now() < until + 2500) void refresh();
    }
  }, 1000);
}

/** De gewone spelpagina */
export function startPage() {
  boot(document.body);
  const admin = location.hash.match(/^#als=([a-z0-9]+)$/)?.[1];
  if (admin) {
    as = admin;
    adminToken = localStorage.getItem("nfcworld.beheer");
    document.body.insertBefore(h("p", { class: "as-bar" }, "Je speelt nu als een ander. ", h("a", { href: "/beheer" }, "Terug naar beheer")), document.body.firstChild);
  }
  cardCode = codeIn(location.pathname);
  void call(cardCode ? "scan" : "me", cardCode ? { code: cardCode } : {}).then(() => {
    // Een onbekend kaartje mag je eigen pagina niet verbergen
    if (!me && token() && message?.bad) {
      const problem = message;
      void call("me").then(() => { message = problem; render(); });
    }
  });
  if (nfcSupported()) void nfcAllowed().then((yes) => { if (yes) void startScanning(false); });
  setInterval(() => void refresh(), 30_000);
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", () => void refresh());
  document.addEventListener("visibilitychange", () => void refresh());
}

/** De telefoon in beheer */
export function startEmbedded(el: HTMLElement, key: () => string | null, onChange: () => void) {
  boot(el);
  remember = forget = () => {};
  changed = onChange;
  return (player: string | null) => {
    if (player === as) return void refresh();
    as = player;
    adminToken = key();
    me = card = message = chosen = null;
    pendingScan = cardCode = null;
    menuOpen = false;
    goTo("tasks");
    if (player && !busy) void call("me");
    else if (!player) render();
  };
}
