import type { CardView, MeView, MissionStatus, MissionView, PlayerResponse, Trace, Visitor } from "../game/views";
import { $, ApiError, clock, dayAndTime, confirmButton, h, post, showVersion } from "./dom";
import { loadKit, PLAYER_TOKEN as TOKEN, stopKit, switchTo } from "./testkit";
import { iphoneNote, isInstalled, notifyPanel, notifyState, subscribe } from "./notify";
import { nfcAllowed, nfcSupported, readTags } from "./nfc";

const codeIn = (path: string) => path.match(/^\/k\/([a-z0-9]+)$/)?.[1] ?? null;
let cardCode = codeIn(location.pathname);

let me: MeView | null = null;
let card: CardView | null = null;
let message: { text: string; bad: boolean } | null = null;
let busy = false;
let shown = "";
let menuOpen = false;
let scanning = false;
let pushKey = "";
let texts: PlayerResponse["texts"] | null = null;
/** Voor welke speler deze telefoon nu is aangemeld */
let pushedFor: string | null = null;
/** Gescand terwijl er nog een verzoek liep */
let pendingScan: string | null = null;
let lastScan = { code: "", at: 0 };

const token = () => localStorage.getItem(TOKEN);

async function call(action: string, body: object = {}, keepCard = false) {
  if (busy) return;
  busy = true;
  try {
    const r = await post<PlayerResponse>(action, token(), body);
    if (r.token) localStorage.setItem(TOKEN, r.token);
    me = r.me;
    pushKey = r.pushKey;
    texts = r.texts;
    if (!me && loadKit()?.active) {
      // Er is een nieuw spel begonnen; de testspelers bestaan niet meer
      stopKit();
      throw new Error("De testspelers horen bij een vorig spel. Start het testen opnieuw in beheer.");
    }
    if (!keepCard) card = r.card;
    message = r.message ? { text: r.message, bad: false } : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) localStorage.removeItem(TOKEN);
    message = { text: e instanceof Error ? e.message : String(e), bad: true };
  } finally {
    busy = false;
  }
  render();
  nextScan();
  void keepNotified();
}

/** Meldt deze telefoon aan voor meldingen, ook opnieuw na een nieuw spel */
async function keepNotified(byHand = false) {
  const who = token();
  if (!me || !who || who === pushedFor || notifyState() !== "on") return;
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

function nextScan() {
  if (!pendingScan || busy) return;
  cardCode = pendingScan;
  pendingScan = null;
  // Zo laat herladen hetzelfde kaartje zien
  history.replaceState(null, "", `/k/${cardCode}`);
  card = null;
  menuOpen = false;
  void call("scan", { code: cardCode }).then(() => scrollTo({ top: 0 }));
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
async function refresh() {
  if (busy || document.hidden || !token() || !me) return;
  if (document.activeElement?.matches("select") || document.querySelector("select[data-touched]")) return;
  if ([...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].some((i) => i.value !== "")) return;
  busy = true;
  try {
    const r = await post<PlayerResponse>("me", token());
    const next = r.me;
    texts = r.texts;
    if (!next) card = null;
    me = next;
    render();
  } catch {
    // Volgende keer beter; de speler hoeft hier niets mee
  } finally {
    busy = false;
  }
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
    !joinable && iphoneNote(null),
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
    button("Bekijk mijn kluisje", () => { card = null; message = null; render(); document.querySelector("#identity")?.scrollIntoView(); }),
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

function cardPanel(c: CardView): HTMLElement | null {
  const panel = (title: string, ...body: (Node | string | null | false)[]) =>
    h("section", { class: "panel scan" }, h("h2", {}, title), ...body);
  const wait = (t: number) => h("p", {}, `Je kunt het om ${clock(t)} weer proberen.`);

  switch (c.kind) {
    case "game": return null;
    case "ownPass": return panel("Dit is jouw pas", h("p", {}, "Laat hem alleen scannen door wie je juiste codenaam noemt."));
    case "door": return c.present
      ? panel("Ga je naar huis?",
        h("p", {}, "Meld je hier af. Je pas komt vrij en niemand krijgt nog een missie over jou."),
        h("button", { type: "button", click: () => void call("leave", { code: cardCode }) }, "Ja, meld me af"),
        h("p", { class: "small" }, "Alleen even naar buiten? Dan hoef je niets te doen."))
      : panel("Tot de volgende keer", h("p", {}, "Je bent afgemeld. Blijf je toch nog even, tik dan hieronder op “Ik doe weer mee” en pak een vrije pas."));
    case "unclaimed": return panel(`Vrije pas, nummer ${c.number}`,
      c.alreadyHasOne
        ? h("p", {}, "Je hebt al een pas. Deze is voor iemand anders.")
        : h("button", { type: "button", click: () => void call("claim", { code: cardCode }) }, "Maak dit mijn pas"));
    case "pass":
      return panel(`De pas van ${c.owner}`,
        c.toast && h("p", {}, "Net samen geproost op ", h("strong", {}, c.toast), "?"),
        c.toast && h("button", { type: "button", click: () => void call("toast", { code: cardCode }) }, "Ja, proost"),
        c.met ? h("p", {}, "Jullie kennen elkaar al.")
          : c.blockedUntil ? wait(c.blockedUntil)
          : form("Welke codenaam noemde je?", "Haal de informatie op", { name: "codenaam", maxlength: "40" },
            (codename) => void call("pass", { code: cardCode, codename })));
    case "place": return placePanel(c);
    case "toast": return panel(`De pas van ${c.owner}`, h("p", {}, c.left === 0
      ? "Proost! Dat waren er drie."
      : `Geteld. Scan binnen 2 minuten nog ${c.left === 1 ? "1 pas" : `${c.left} passen`}.`));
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
    case "secret": return panel(c.first ? "Geheime kaart gevonden" : "Geheime kaart", c.story && h("p", { class: "hint story" }, c.story), h("p", {}, c.found));
  }
}

// ---------- eigen pagina ----------

const MISSIONS: Record<MissionView["type"], string> = {
  contact: "Leg contact", intercept: "Onderschep", search: "Zoek de geheime kaart",
  regular: "Word stamgast", shadow: "Schaduw", word: "Ontlok het wachtwoord", toast: "Breng een toost uit",
};

const STATUS: Record<MissionStatus, string> = {
  new: "Nieuw", busy: "Bezig", waiting: "Even wachten", late: "Bijna te laat", done: "Klaar", dropped: "Weggegooid",
};
const bar = (title: string, status: MissionStatus) =>
  [h("h2", {}, title), h("span", { class: "status" }, STATUS[status])];

/** Ingeklapte missies, onthouden op deze telefoon */
const FOLDED = "nfcworld.ingeklapt";
const folded = new Set<string>(JSON.parse(localStorage.getItem(FOLDED) ?? "[]") as string[]);
function folder(id: string, title: string, status: MissionStatus, body: (Node | string | null | false)[]): HTMLElement {
  const el = h("details", {
    class: "panel mission", open: !folded.has(id),
    toggle: () => {
      if (el.open === !folded.has(id)) return;
      if (el.open) folded.delete(id);
      else folded.add(id);
      localStorage.setItem(FOLDED, JSON.stringify([...folded].slice(-100)));
    },
  }, h("summary", { class: `bar ${status}` }, ...bar(title, status)), ...body);
  return el;
}

/** Waar een missie over ging, in één zin */
function aim(m: MissionView): string {
  switch (m.type) {
    case "contact": return `Vind de agent met codenaam ${m.codename} en scan de pas.`;
    case "intercept": return `Achterhaal de codenaam van ${m.contactName} en scan de pas.`;
    case "regular": return `Sta tegelijk in de bezoekerslijst van ${(m.places ?? []).map((p) => p.name).join(", ")}.`;
    case "shadow": return `Ontdek waar ${m.contactName} het laatst was.`;
    case "word": return `Laat ${m.contactName} het woord “${m.word}” zeggen.`;
    case "toast": return `Proost met drie gasten op ${m.word}.`;
    case "search": return `Zoek de verstopte kaart. ${m.place}`;
  }
}

function missionPanel(m: MissionView): HTMLElement {
  const body: (Node | string | null | false)[] = [];
  if (m.type === "contact") {
    body.push(
      h("p", {}, "Vind de agent met deze codenaam. Spreek diegene ermee aan en scan de pas."),
      h("p", { class: "codename" }, m.codename ?? ""),
      factList(m.facts),
      h("p", {}, "Het is een van deze gasten: ", h("strong", {}, (m.candidates ?? []).join(", ")), "."));
  } else if (m.type === "intercept") {
    body.push(
      h("p", {}, h("strong", {}, m.contactName ?? ""), " geeft vanavond informatie door. Achterhaal de codenaam, spreek diegene ermee aan en scan de pas. Alleen de eerste krijgt de informatie."),
      h("p", { class: "small" }, m.breakInAt && `De codenaam ligt in het kluisje van ${m.contactName}. Je vindt het hier: ${m.breakInAt}.`,
        me!.guests.length > 2 && " Misschien kent een andere gast hem ook."),
      ...m.hints.map((t) => h("p", { class: "hint" }, t)),
      m.facts.length > 0 && factList(m.facts));
  } else if (m.type === "regular") {
    body.push(h("p", {}, "Zorg dat je op deze plekken tegelijk in de bezoekerslijst staat. Scan ze allemaal, en wees sneller dan de anderen je eruit duwen."),
      h("ul", {}, ...(m.places ?? []).map((p) => h("li", {}, p.name, p.ok && h("strong", {}, ", je staat erin")))));
  } else if (m.type === "shadow") {
    body.push(h("p", {}, "Ontdek op welke plek ", h("strong", {}, m.contactName ?? ""), " het laatst was. De bezoekerslijsten tonen codenamen, dus zoek uit wie wie is."));
    {
      if (m.blockedUntil) body.push(h("p", { class: "hint" }, `Je mag om ${clock(m.blockedUntil)} weer antwoorden.`));
      else {
        const where = h("select", {}, ...(m.places ?? []).map((p) => h("option", { value: p.code }, p.name)));
        body.push(h("label", {}, "Waar was je doelwit het laatst?", where),
          h("button", { type: "button", click: () => void call("shadow", { id: m.id, code: where.value }, true) }, "Geef je antwoord"));
      }
    }
  } else if (m.type === "word") {
    body.push(h("p", {}, "Laat ", h("strong", {}, m.contactName ?? ""), " dit woord zeggen, zonder het zelf te noemen:"),
      h("p", { class: "codename" }, m.word ?? ""));
    body.push(m.claimed
      ? h("p", { class: "hint" }, `Wacht op bevestiging. ${m.contactName} ziet de vraag op de eigen spelpagina.`)
      : h("button", { type: "button", click: () => void call("word", { id: m.id }, true) }, "Het woord is gevallen"));
  } else if (m.type === "toast") {
    body.push(h("p", {}, "Laat drie gasten samen met je proosten op ", h("strong", {}, m.word ?? ""), ". Water telt ook."),
      h("p", { class: "small" }, "Vraag daarna of je hun pas mag scannen, alle drie binnen 2 minuten, en tik op “Ja, proost”."));
  } else {
    body.push(h("p", {}, "Ergens in huis ligt een kaart verstopt. Je aanwijzing:"), h("p", { class: "hint" }, m.place ?? ""));
  }
  if (m.nextHintAt) body.push(h("p", { class: "small" }, `Lukt het niet? Om ${clock(m.nextHintAt)} staat hier een extra hint.`));
  body.push(m.from && h("p", { class: "small" }, `Ondertekend door ${m.from}`),
    h("div", { class: "buttons" },
      h("button", { type: "button", class: "quiet", click: () => void call("drop", { id: m.id }, true) }, "Gooi weg"),
      m.canReportGone && confirmButton(m.type === "contact" || m.type === "intercept" ? "Contact is weg" : "Geef me een andere missie", "Zeker weten? Dit kan één keer", () => void call("gone", { id: m.id }, true))));
  return folder(m.id, MISSIONS[m.type], m.status, body);
}

function missions(v: MeView): HTMLElement[] {
  if (!v.present) return [h("section", { class: "panel" }, h("h2", {}, "Je bent afgemeld"),
    h("button", { type: "button", click: () => void call("present", { present: true }) }, "Ik doe weer mee"))];
  if (v.missions.length > 0) return v.missions.map(missionPanel);
  if (v.tasks.length > 0) return [];
  return [h("section", { class: "panel" }, h("h2", {}, "Kijk rond"),
    h("p", {}, texts?.quiet ?? ""))];
}

/** Opdrachten uit events. Ze lopen af, dus ze staan boven de gewone missies. */
function taskPanel(t: MeView["tasks"][number]): HTMLElement {
  const send = (who: string | null) => void call("seen", { id: t.id, who }, true);
  const who = h("select", { required: true }, h("option", { value: "" }, "Kies een naam"), ...t.people.map((p) => h("option", { value: p.id }, p.name)));
  return folder(t.id, t.kind === "go" ? "Opdracht" : "Hou je ogen open", t.status, [
    h("p", { class: "story" }, t.text),
    t.kind === "go"
      ? h("p", { class: "hint" }, "Scan ", h("strong", {}, t.place), " vóór ", h("strong", {}, clock(t.until)), ".")
      : h("p", { class: "hint" }, t.over ? "De tijd is om. Geef nu door wie je zag." : h("span", {}, "Wie scant ", h("strong", {}, t.place), " vóór ", h("strong", {}, clock(t.until)), "?")),
    t.kind === "watch" && h("form", { submit: (e) => { e.preventDefault(); send(who.value); } },
      h("label", {}, "Wie zag je", who),
      h("button", { type: "submit" }, "Geef deze naam door"),
      t.over && h("button", { type: "button", class: "quiet", click: () => send(null) }, "Er kwam niemand"),
      h("p", { class: "small" }, "Je mag één keer antwoorden.")),
    h("p", { class: "small" }, `Ondertekend door ${t.from}`),
    confirmButton("Gooi weg", "Zeker weten? Dit kan niet terug", () => void call("dropTask", { id: t.id }, true)),
  ]);
}

const talkPanel = () => h("section", { class: "panel todo" }, h("h2", {}, "De dossiers zijn open"),
  h("p", {}, "Je mag nu alles aan elkaar laten zien. Begin hier eens mee:"),
  h("ul", {}, ...(texts?.talk ?? []).map((q) => h("li", {}, q))),
  h("p", { class: "small" }, texts?.end ?? ""));

/** Balk om op één telefoon van speler te wisselen en kaartjes zonder kaartje te scannen */
function testBar(): HTMLElement | false {
  const kit = loadKit();
  if (!kit) return false;
  const who = h("select", {
    change: () => { switchTo(who.value || null); history.replaceState(null, "", "/"); cardCode = null; card = null; me = null; void call("me"); },
  }, h("option", { value: "", selected: !kit.active }, "Mijzelf"),
    ...kit.players.map((p) => h("option", { value: p.name, selected: p.name === kit.active }, p.name)));
  const what = h("select", {
    change: () => { pendingScan = what.value; what.blur(); nextScan(); },
  }, h("option", { value: "", selected: true, disabled: true }, "Kies een kaartje"),
    ...kit.cards.map((c) => h("option", { value: c.code }, c.name)));
  return h("section", { class: "test" },
    h("label", {}, "Je speelt nu als", who),
    h("label", {}, "Doe alsof je scant", what),
    h("button", { type: "button", class: "quiet", click: () => { stopKit(); location.href = "/beheer"; } }, "Stop met testen"));
}

const scanControl = () => nfcSupported() && (scanning
  ? h("p", { class: "small" }, "Scannen staat aan. Hou een kaartje tegen je telefoon terwijl deze pagina open is.")
  : h("button", { type: "button", click: () => void startScanning(true) }, "Zet scannen aan"));

function home(v: MeView): (HTMLElement | false | null)[] {
  return [
    v.talk && talkPanel(),
    ...v.tasks.map(taskPanel),
    iphoneNote(v),
    notifyState() === "ask" && notifyPanel(v.recovery, v.reachable, () => void enableNotifications()),
    v.present && !v.hasPass && h("section", { class: "panel todo" }, h("h2", {}, "Pak een pas"),
      h("p", {}, "Scan bij de deur een vrije pas.")),
    ...v.confirm.map((c) => h("section", { class: "panel todo" }, h("h2", {}, `Een vraag van ${texts?.sender}`),
      h("p", {}, `Heb je tegen ${c.name} het woord “${c.word}” gezegd?`),
      h("div", { class: "buttons" },
        h("button", { type: "button", click: () => void call("confirm", { id: c.id, yes: true }, true) }, "Ja, betrapt"),
        h("button", { type: "button", class: "quiet", click: () => void call("confirm", { id: c.id, yes: false }, true) }, "Nee")))),
    v.pings.length > 0 && h("section", { class: "panel" }, h("h2", {}, "Berichten"),
      h("ul", { class: "log" }, ...v.pings.map((p) => h("li", {}, h("time", {}, clock(p.at)), " ", p.text, p.from && h("span", { class: "small" }, ` (${p.from})`))))),
    ...missions(v),
    h("section", { class: "panel identity", id: "identity" },
      h("h2", {}, "Jouw geheime identiteit"),
      h("p", { class: "codename" }, v.codename),
      factList(v.cover),
      h("p", { class: "small" }, "Noemt iemand je juiste codenaam? Dan laat je je pas scannen. Je houdt deze naam de hele avond. Over jezelf mag je ontwijken, maar niet liegen. Over anderen mag je alles zeggen.")),
    h("section", { class: "panel" }, h("h2", {}, "Jouw dossier"),
      v.known.length + v.notes.length + v.picklocks + v.disguises === 0 && h("p", {}, "Nog leeg. Verdacht leeg."),
      h("ul", {},
        v.picklocks > 0 && h("li", {}, v.picklocks === 1 ? "1 loper" : `${v.picklocks} lopers`),
        v.disguises > 0 && h("li", {}, `${v.disguises === 1 ? "1 vermomming" : `${v.disguises} vermommingen`}, voor je volgende bezoek`),
        ...v.known.map((k) => h("li", {}, `${k.name} is `, h("strong", {}, k.codename), ".")),
        ...v.notes.map((n) => h("li", { class: "story" }, n)))),
    v.log.length > 0 && h("section", { class: "panel" }, h("h2", {}, "Logboek"),
      h("ul", { class: "log" }, ...v.log.map((l) => h("li", {}, h("time", {}, clock(l.at)), " ", l.text)))),
    h("section", { class: "panel" }, h("h2", {}, "Op het feest"), h("p", {}, v.guests.join(", "))),
  ];
}

/** Alles wat je tijdens het spelen niet steeds hoeft te zien */
function menu(v: MeView): (HTMLElement | false | null)[] {
  const state = notifyState();
  const old = (title: string, status: MissionStatus, ...body: (Node | string | null | false)[]) =>
    h("section", { class: "panel mission" }, h("div", { class: `bar ${status}` }, ...bar(title, status)), ...body);
  return [
    h("button", { type: "button", click: () => showMenu(false) }, "Terug naar het spel"),
    h("h2", {}, "Weggegooide missies"),
    v.dropped.length === 0 && h("p", { class: "small" }, "Nog niets weggegooid."),
    ...v.dropped.map((m) => old(MISSIONS[m.type], m.status, h("p", {}, aim(m)),
      h("button", { type: "button", click: () => { menuOpen = false; void call("resume", { id: m.id }, true); } }, "Toch doen"))),
    h("h2", {}, "Afgeronde missies"),
    v.finished.length === 0 && h("p", { class: "small" }, "Nog niets afgerond."),
    ...v.finished.map((m) => old(MISSIONS[m.type], "done", m.note && h("p", {}, m.note))),
    state === "on" ? h("p", { class: "small" }, "Meldingen staan aan.") : notifyPanel(v.recovery, v.reachable, () => void enableNotifications()),
    h("section", { class: "panel" }, h("h2", {}, "Herstelcode"),
      h("p", {}, "Andere telefoon of browser? Vul daar deze code in: ", h("strong", {}, v.recovery)),
      v.present && confirmButton("Ik ga naar huis", "Zeker weten?", () => { menuOpen = false; void call("present", { present: false }); })),
  ];
}

function showMenu(open: boolean) {
  menuOpen = open;
  render();
  scrollTo({ top: 0 });
}

function render() {
  // Niet opnieuw tekenen als er niets veranderd is: scheelt springende knoppen
  const state = JSON.stringify([me, texts, card, message, scanning, menuOpen, notifyState(), loadKit()]);
  if (state === shown) return;
  shown = state;
  $("#status").textContent = me?.name ?? "";
  $("#score").textContent = me && me.chips !== null ? chips(me.chips) : "";
  if (!me) menuOpen = false;
  $("#menu").hidden = !me || menuOpen;
  const parts = me ? menuOpen ? menu(me) : [card && cardPanel(card), scanControl(), ...home(me)] : [...welcome(), card?.kind !== "game" && scanControl()];
  const testing = testBar();
  $("#app").replaceChildren(
    ...(testing ? [testing] : []),
    ...(message ? [h("p", { class: message.bad ? "message bad" : "message", role: "status" }, message.text)] : []),
    ...parts.filter((p): p is HTMLElement => !!p));
}

$("#menu").addEventListener("click", () => showMenu(true));
showVersion();
void call(cardCode ? "scan" : "me", cardCode ? { code: cardCode } : {}).then(() => {
  // Een onbekend kaartje mag je eigen pagina niet verbergen
  if (!me && token() && message?.bad) {
    const problem = message;
    void call("me").then(() => { message = problem; render(); });
  }
});
if (nfcSupported()) void nfcAllowed().then((yes) => { if (yes) void startScanning(false); });
document.addEventListener("change", (e) => { if (e.target instanceof HTMLSelectElement) e.target.dataset.touched = ""; });
setInterval(() => void refresh(), 30_000);
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", () => void refresh());
document.addEventListener("visibilitychange", () => void refresh());
