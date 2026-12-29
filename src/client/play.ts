// De spelpagina. Staat op de telefoon van een speler, en ook in beheer als je iemand overneemt.
import type { AskView, CardView, MeView, PlayerResponse, QuestStatus, QuestView, Trace, Visitor } from "../game/views";
import { ApiError, clock, confirmButton, dayAndTime, h, post, some } from "./dom";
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
    if (!keepCard) card = r.card;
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
      if (newest) { chosen = me?.quests[0]?.id ?? null; card = message = null; }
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

  if (c.button) body.push(c.againAt
    ? h("p", { class: "small" }, `Dit kan om ${clock(c.againAt)} weer.`)
    : button(c.cost > 0 ? `${c.button} (${chips(c.cost)})` : c.button, () => atPlace({ what: "use" })));
  if (c.elsewhere.length > 0) {
    const where = h("select", {}, ...c.elsewhere.map((p) => h("option", { value: p.code }, p.name)));
    body.push(h("label", {}, "Of vraag wie ergens anders was", where),
      button("Vraag het de barman (1 fiche)", () => atPlace({ what: "peek", place: where.value }), "quiet"));
  }
  if (c.action === "roulette") body.push(c.chipAt
    ? h("p", { class: "small" }, `Je mag om ${clock(c.chipAt)} weer.`)
    : h("div", { class: "answers" },
      button("Pak een gratis fiche", () => atPlace({ what: "collect" })),
      button("Zet 1 fiche op rood", () => atPlace({ what: "bet", color: "rood" }), "quiet"),
      button("Zet 1 fiche op zwart", () => atPlace({ what: "bet", color: "zwart" }), "quiet")));
  if (c.action === "mailbox") {
    body.push(h("p", { class: "hint" }, c.letter ? `Er ligt een briefje: “${c.letter}”` : "De brievenbus is nog leeg."));
    if (c.againAt) body.push(h("p", { class: "small" }, `Je mag om ${clock(c.againAt)} weer een briefje achterlaten.`));
    else {
      const about = h("select", {}, ...c.people.map((p) => h("option", { value: p.id }, p.name)));
      const sentence = h("select", {}, ...c.sentences.map((l) => h("option", { value: l }, l.replaceAll("{naam}", "…"))));
      body.push(h("label", {}, "Over wie", about), h("label", {}, "Wat schrijf je", sentence),
        button("Laat een briefje achter", () => atPlace({ what: "letter", sentence: sentence.value, about: about.value }), "quiet"));
    }
  }
  if (c.action === "balcony") body.push(h("ul", {}, ...c.busy.map((b) =>
    h("li", {}, `${b.name}: ${b.count === 1 ? "1 bezoeker" : `${b.count} bezoekers`}`))));
  if (c.action === "lockers") body.push(
    button("Bekijk mijn kluisje", () => { card = null; message = null; render(); root.querySelector("#identity")?.scrollIntoView(); }),
    h("h3", {}, "Of breek in bij"),
    c.lockers.length === 0 ? h("p", {}, "Er zijn nog geen andere spelers.")
      : h("div", { class: "answers" }, ...c.lockers.map((p) => button(p.name, () => void call("locker", { code: cardCode, target: p.id }), "quiet"))));
  if (c.action === "guestbook") {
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
    case "choice": return [question, h("div", { class: "answers" }, ...ask.options.map((o) => confirmButton(o.text, "Zeker weten?", () => send(o.id), "")))];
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
  h("p", {}, "Je mag nu alles aan elkaar laten zien. Begin hier eens mee:"),
  h("ul", {}, ...(texts?.talk ?? []).map((q) => h("li", {}, q))),
  h("p", { class: "small" }, texts?.end ?? ""));

const scanControl = () => !as && nfcSupported() && !scanning
  && h("button", { type: "button", click: () => void startScanning(true) }, "Zet scannen aan");

function home(v: MeView): (HTMLElement | false | null | undefined)[] {
  const full = v.known.length + v.notes.length + v.items.length + v.picklocks + v.disguises > 0;
  return [
    v.talk && talkPanel(),
    ...quests(v),
    !as && iphoneNote(v),
    !as && notifyState() === "ask" && notifyPanel(v.recovery, v.reachable, () => void enableNotifications()),
    v.present && !v.hasPass && h("section", { class: "panel todo" }, h("h2", {}, "Pak een ID-kaart"),
      h("p", {}, "Scan bij de deur een vrije kaart.")),
    v.messages.length > 0 && h("section", { class: "panel" }, h("h2", {}, "Berichten"),
      h("ul", { class: "log" }, ...v.messages.map((p) => h("li", {}, h("time", {}, clock(p.at)), " ", p.text, p.from && h("span", { class: "small" }, ` (${p.from})`))))),
    h("details", { class: "panel identity", id: "identity" },
      h("summary", {}, "Jouw geheime identiteit"),
      h("p", { class: "codename" }, v.codename),
      factList(v.cover),
      h("p", { class: "small" }, "Noemt iemand je codenaam? Dan laat je je ID-kaart scannen.")),
    h("details", { class: "panel" }, h("summary", {}, "Jouw dossier"),
      !full && h("p", {}, "Nog leeg. Verdacht leeg."),
      h("ul", {},
        ...v.items.map((i) => h("li", {}, h("strong", {}, i.name), i.text && `. ${i.text}`)),
        v.picklocks > 0 && h("li", {}, v.picklocks === 1 ? "1 loper" : `${v.picklocks} lopers`),
        v.disguises > 0 && h("li", {}, `${v.disguises === 1 ? "1 vermomming" : `${v.disguises} vermommingen`}, voor je volgende bezoek`),
        ...v.known.map((k) => h("li", {}, `${k.name} is `, h("strong", {}, k.codename), ".")),
        ...v.notes.map((n) => h("li", { class: "story" }, n)))),
  ];
}

/** Alles wat je tijdens het spelen niet steeds hoeft te zien */
function menu(v: MeView): (HTMLElement | false | null)[] {
  return [
    h("button", { type: "button", click: () => showMenu(false) }, "Terug naar het spel"),
    h("details", { class: "panel" }, h("summary", {}, `Oude opdrachten (${v.past.length})`),
      ...v.past.map((q) => h("details", { class: "mission past" }, h("summary", { class: `bar ${q.status}` }, ...bar(q)), h("p", { class: "story" }, q.text)))),
    h("details", { class: "panel" }, h("summary", {}, "Logboek"),
      h("ul", { class: "log" }, ...v.log.map((l) => h("li", {}, h("time", {}, clock(l.at)), " ", l.text)))),
    h("details", { class: "panel" }, h("summary", {}, `Op het feest (${v.guests.length})`), h("p", {}, v.guests.join(", "))),
    !as && (notifyState() === "on" ? h("p", { class: "small" }, "Meldingen staan aan.") : notifyPanel(v.recovery, v.reachable, () => void enableNotifications())),
    h("section", { class: "panel" }, h("h2", {}, "Herstelcode"),
      h("p", {}, "Andere telefoon? Vul daar deze code in: ", h("strong", {}, v.recovery)),
      v.present && confirmButton("Ik ga naar huis", "Zeker weten?", () => { menuOpen = false; void call("present", { present: false }); })),
  ];
}

function showMenu(open: boolean) {
  menuOpen = open;
  render();
  top();
}

function render() {
  // Niet opnieuw tekenen als er niets veranderd is: scheelt springende knoppen
  const state = JSON.stringify([as, me, texts, card, message, scanning, menuOpen, chosen, !as && notifyState()]);
  if (state === shown) return;
  shown = state;
  if (!me) menuOpen = false;
  const opened = new Set([...main.querySelectorAll("details[open] > summary")].map((s) => s.textContent));
  const parts = me ? menuOpen ? menu(me) : [countdown(me), card && cardPanel(card), scanControl(), ...home(me)]
    : as ? [] : [...welcome(), card?.kind !== "game" && scanControl()];
  main.replaceChildren(...some<Node>(
    me && h("header", {}, h("span", {}, me.name), h("b", {}, me.chips !== null ? chips(me.chips) : ""),
      !menuOpen && h("button", { type: "button", class: "quiet", click: () => showMenu(true) }, "Menu")),
    message && h("p", { class: message.bad ? "message bad" : "message", role: "status" }, message.text), ...parts));
  for (const d of main.querySelectorAll("details")) if (opened.has(d.querySelector("summary")!.textContent)) d.open = true;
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
  remember = () => {};
  changed = onChange;
  return (player: string | null) => {
    if (player === as) return void refresh();
    as = player;
    adminToken = key();
    me = card = message = chosen = null;
    pendingScan = cardCode = null;
    menuOpen = false;
    if (player && !busy) void call("me");
    else if (!player) render();
  };
}
