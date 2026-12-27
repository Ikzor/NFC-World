import { LETTERS } from "../game/content";
import type { CardView, MeView, MissionView, PlayerResponse, Trace, Visitor } from "../game/views";
import { $, ApiError, clock, confirmButton, h, post, showVersion } from "./dom";
import { loadKit, PLAYER_TOKEN as TOKEN, stopKit, switchTo } from "./testkit";
import { isInstalled, notifyPanel, notifyState, subscribe } from "./notify";
import { nfcAllowed, nfcSupported, readTags } from "./nfc";

const codeIn = (path: string) => path.match(/^\/k\/([a-z0-9]+)$/)?.[1] ?? null;
let cardCode = codeIn(location.pathname);

let me: MeView | null = null;
let card: CardView | null = null;
let message: { text: string; bad: boolean } | null = null;
let busy = false;
let shown = "";
let scanning = false;
let pushKey = "";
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
  if ([...document.querySelectorAll("input")].some((i) => i.value !== "")) return;
  busy = true;
  try {
    const next = (await post<PlayerResponse>("me", token())).me;
    if (!next || next.phase !== me.phase || next.round !== me.round) card = card?.kind === "secret" ? card : null;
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

function welcome(): HTMLElement[] {
  const joinable = card?.kind === "game";
  return [
    h("section", { class: "hero" },
      h("h1", {}, "Vertrouw niemand."),
      h("p", {}, joinable
        ? "Je bent zojuist gerekruteerd. Onder welke naam kent men je hier?"
        : "Scan de gamekaart bij de deur om mee te spelen."),
      joinable && form("Je naam", "Meld je aan", { name: "naam", maxlength: "20" }, (name) => void call("join", { code: cardCode, name }, true))),
    h("details", { class: "panel", open: isInstalled() },
      h("summary", {}, "Ik deed al mee"),
      form("Herstelcode", "Ga verder", { name: "herstelcode", maxlength: "10", autocapitalize: "characters" },
        (recovery) => void call("recover", { recovery }, true))),
  ];
}

// ---------- gescand kaartje ----------

const atPlace = (body: object) => void call("place", { code: cardCode, ...body });
const chips = (n: number) => (n === 1 ? "1 fiche" : `${n} fiches`);

/** De bezoekerslijst en je eigen spoor; gelijk op elke locatie en bij de kluis */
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
    h("p", { class: "small" }, "Deze locatie is nu dicht. Kom terug tijdens een ronde."));
  body.unshift(...c.notices.map((n) => h("p", { class: "hint" }, n)));
  const button = (label: string, click: () => void, cls = "") => h("button", { type: "button", class: cls, click }, label);

  if (c.button) body.push(c.usesLeft === 0
    ? h("p", { class: "small" }, "Dit heb je deze ronde al gedaan.")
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
    if (c.usesLeft === 0) body.push(h("p", { class: "small" }, "Je hebt deze ronde al een briefje achtergelaten."));
    else {
      const about = h("select", {}, ...c.people.map((p) => h("option", { value: p.id }, p.name)));
      const sentence = h("select", {}, ...LETTERS.map((l, i) => h("option", { value: i }, l.replace("{n}", "…"))));
      body.push(h("label", {}, "Over wie", about), h("label", {}, "Wat schrijf je", sentence),
        button("Laat een briefje achter", () => atPlace({ what: "letter", sentence: Number(sentence.value), about: about.value }), "quiet"));
    }
  }
  if (c.action === "balcony") body.push(h("ul", {}, ...c.busy.map((b) =>
    h("li", {}, `${b.name}: ${b.count === 1 ? "1 bezoeker" : `${b.count} bezoekers`}`))));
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
    case "unclaimed": return panel(`Vrije pas, nummer ${c.number}`,
      c.alreadyHasOne
        ? h("p", {}, "Je hebt al een pas. Deze is voor iemand anders.")
        : h("button", { type: "button", click: () => void call("claim", { code: cardCode }) }, "Maak dit mijn pas"));
    case "pass":
      if (!c.active) return panel(`De pas van ${c.owner}`, h("p", {}, "Er is nu geen ronde bezig."));
      return panel(`De pas van ${c.owner}`,
        c.blockedUntil ? wait(c.blockedUntil)
          : form("Welke codenaam noemde je?", "Haal de informatie op", { name: "codenaam", maxlength: "40" },
            (codename) => void call("pass", { code: cardCode, codename })));
    case "vault":
      return panel("De kluis",
        h("button", { type: "button", click: () => { card = null; message = null; render(); document.querySelector("#account")?.scrollIntoView(); } }, "Bekijk mijn account"),
        h("h3", {}, "Of breek in bij"),
        !c.active ? h("p", {}, "Inbreken kan alleen tijdens een ronde.")
          : c.accounts.length === 0 ? h("p", {}, "Er zijn nog geen andere spelers.")
          : h("div", { class: "answers" }, ...c.accounts.map((a) =>
            h("button", { type: "button", class: "quiet", click: () => void call("account", { code: cardCode, target: a.id }) }, a.name))),
        c.active && c.trace && traces(c.visitors, c.trace));
    case "place": return placePanel(c);
    case "toast": return panel(`De pas van ${c.owner}`, h("p", {}, c.left === 0
      ? `Proost! Opdracht gelukt: ${c.points} punten.`
      : `Geteld. Scan binnen 2 minuten nog ${c.left === 1 ? "1 pas" : `${c.left} passen`}.`));
    case "account": {
      const back = h("button", { type: "button", class: "quiet", click: () => void call("scan", { code: cardCode }) }, "Terug naar de kluis");
      if (c.codename) return panel(`Het account van ${c.owner}`, h("p", {}, "Codenaam deze ronde:"), h("p", { class: "codename" }, c.codename), back);
      return panel(`Het account van ${c.owner}`,
        ...(c.blockedUntil ? [wait(c.blockedUntil)] : [
          h("p", {}, c.question),
          h("p", { class: "small" }, "Een fout antwoord verraadt je. Weet je het niet, loop dan rustig weg."),
          h("div", { class: "answers" }, ...c.options.map((answer) =>
            h("button", { type: "button", class: "quiet", click: () => void call("vault", { code: cardCode, target: c.id, answer }) }, answer))),
        ]),
        c.canPick && h("button", { type: "button", click: () => void call("vault", { code: cardCode, target: c.id, picklock: true }) }, "Gebruik je loper"),
        back);
    }
    case "secret": return panel(c.first ? "Geheime kaart gevonden" : "Geheime kaart", h("p", {}, c.found));
  }
}

// ---------- eigen pagina ----------

function missionPanel(m: MissionView): HTMLElement {
  const title = { contact: "Leg contact", intercept: "Onderschep", search: "Zoek de geheime kaart",
    regular: "Word stamgast", shadow: "Schaduw", word: "Ontlok het wachtwoord", toast: "Breng een toost uit" }[m.type];
  const body: (Node | string | null | false)[] = [];
  if (m.type === "contact") {
    body.push(
      h("p", {}, "Vind de agent met deze codenaam. Spreek diegene ermee aan en scan de pas."),
      h("p", { class: "codename" }, m.codename ?? ""),
      factList(m.facts),
      h("p", {}, "Het is een van deze gasten: ", h("strong", {}, (m.candidates ?? []).join(", ")), "."));
  } else if (m.type === "intercept") {
    body.push(
      h("p", {}, h("strong", {}, m.contactName ?? ""), " geeft vanavond informatie door. Achterhaal de codenaam, spreek diegene ermee aan en scan de pas. De eerste die dat doet, verdient het meest."),
      h("p", { class: "small" }, "Je vindt de codenaam door in de kluis in te breken op het account.",
        me!.standings.length > 2 && " Misschien kent een andere gast hem ook."),
      ...m.hints.map((t) => h("p", { class: "hint" }, t)),
      m.facts.length > 0 && factList(m.facts));
  } else if (m.type === "regular") {
    body.push(h("p", {}, "Zorg dat je op deze plekken tegelijk in de bezoekerslijst staat. Scan ze allemaal, en wees sneller dan de anderen je eruit duwen."),
      h("ul", {}, ...(m.places ?? []).map((p) => h("li", {}, p.name, p.ok && h("strong", {}, ", je staat erin")))));
  } else if (m.type === "shadow") {
    body.push(h("p", {}, "Ontdek op welke plek ", h("strong", {}, m.contactName ?? ""), " het laatst was. De bezoekerslijsten tonen codenamen, dus zoek uit wie wie is."));
    if (!m.done) {
      if (m.blockedUntil) body.push(h("p", { class: "hint" }, `Je mag om ${clock(m.blockedUntil)} weer antwoorden.`));
      else {
        const where = h("select", {}, ...(m.places ?? []).map((p) => h("option", { value: p.code }, p.name)));
        body.push(h("label", {}, "Waar was je doelwit het laatst?", where),
          h("button", { type: "button", click: () => void call("shadow", { code: where.value }, true) }, "Geef je antwoord"));
      }
    }
  } else if (m.type === "word") {
    body.push(h("p", {}, "Laat ", h("strong", {}, m.contactName ?? ""), " dit woord zeggen, zonder het zelf te noemen:"),
      h("p", { class: "codename" }, m.word ?? ""));
    if (!m.done) body.push(m.claimed
      ? h("p", { class: "hint" }, `Wacht op bevestiging. ${m.contactName} ziet de vraag op de eigen spelpagina.`)
      : h("button", { type: "button", click: () => void call("word", {}, true) }, "Het woord is gevallen"));
  } else if (m.type === "toast") {
    body.push(h("p", {}, "Laat drie gasten samen met je proosten op ", h("strong", {}, m.word ?? ""), ". Water telt ook."),
      h("p", { class: "small" }, "Vraag daarna of je hun pas mag scannen, alle drie binnen 2 minuten."));
  } else {
    body.push(h("p", {}, "Ergens in huis ligt een kaart verstopt. Je aanwijzing:"), h("p", { class: "hint" }, m.place ?? ""));
  }
  if (m.done) body.unshift(h("p", { class: "stamp" }, `Voltooid, ${m.points} ${m.points === 1 ? "punt" : "punten"}`));
  if (m.rivalWasFirst) body.push(h("p", { class: "hint" }, "Iemand was je voor. Je kunt nog 1 punt verdienen."));
  if (m.nextHintAt) body.push(h("p", { class: "small" }, `Lukt het niet? Om ${clock(m.nextHintAt)} staat hier een extra hint.`));
  if (m.canReportGone) body.push(confirmButton(m.type === "contact" || m.type === "intercept" ? "Contact is weg" : "Geef me een andere opdracht", "Zeker weten? Dit kan één keer", () => void call("gone", {}, true)));
  return h("section", { class: `panel mission${m.done ? " done" : ""}` }, h("h2", {}, title), ...body);
}

function status(v: MeView): HTMLElement {
  if (v.phase === "lobby") return h("section", { class: "panel" }, h("h2", {}, "Nog even wachten"),
    h("p", {}, "De eerste ronde begint zo. Leer intussen je dekmantel uit je hoofd."));
  if (v.phase === "break") return h("section", { class: "panel" }, h("h2", {}, `Ronde ${v.round} is voorbij`),
    h("p", {}, "Straks krijg je een nieuwe codenaam en een nieuwe opdracht."));
  if (!v.present) return h("section", { class: "panel" }, h("h2", {}, "Je bent afgemeld"),
    h("button", { type: "button", click: () => void call("present", { present: true }) }, "Ik doe weer mee"));
  if (v.mission) return missionPanel(v.mission);
  return h("section", { class: "panel" }, h("h2", {}, "Nog geen opdracht"),
    h("p", {}, "Er zijn nog te weinig spelers met een pas. Je opdracht komt vanzelf."));
}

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
  const ranking = h("ol", { class: "ranking" }, ...v.standings.map((p) =>
    h("li", {}, h("span", {}, p.name + (p.present ? "" : " (weg)")), h("b", {}, String(p.score)))));
  if (v.results) {
    const top = v.results[0]!;
    const winners = v.results.filter((r) => r.score === top.score).map((r) => r.name);
    return [
      h("section", { class: "hero" }, h("p", {}, winners.length > 1 ? "De winnaars zijn" : "De winnaar is"), h("h1", {}, winners.join(" en ")),
        h("p", {}, `met ${top.score} ${top.score === 1 ? "punt" : "punten"}`)),
      h("section", { class: "panel" }, h("h2", {}, "Alle identiteiten onthuld"),
        ...v.results.map((r) => h("div", { class: "reveal" }, h("h3", {}, `${r.name}, ${r.score}`),
          h("p", {}, r.codenames.join(", ") || "Geen codenaam"), h("p", { class: "small" }, r.cover.join(", "))))),
    ];
  }
  return [
    notifyPanel(v.recovery, () => void enableNotifications()),
    !v.hasPass && h("section", { class: "panel todo" }, h("h2", {}, "Pak een pas"),
      h("p", {}, "Scan bij de deur een vrije pas.")),
    ...v.confirm.map((c) => h("section", { class: "panel todo" }, h("h2", {}, "Een vraag van de Dienst"),
      h("p", {}, `Heb je tegen ${c.name} het woord “${c.word}” gezegd?`),
      h("div", { class: "buttons" },
        h("button", { type: "button", click: () => void call("confirm", { id: c.id, yes: true }, true) }, "Ja, betrapt"),
        h("button", { type: "button", class: "quiet", click: () => void call("confirm", { id: c.id, yes: false }, true) }, "Nee")))),
    v.pings.length > 0 && h("section", { class: "panel" }, h("h2", {}, "Berichten van de Dienst"),
      h("ul", { class: "log" }, ...v.pings.map((p) => h("li", {}, h("time", {}, clock(p.at)), " ", p.text)))),
    status(v),
    h("section", { class: "panel identity", id: "account" },
      h("h2", {}, "Jouw geheime identiteit"),
      v.codename && h("p", { class: "codename" }, v.codename),
      factList(v.cover),
      h("p", { class: "small" }, "Noemt iemand je juiste codenaam? Dan laat je je pas scannen. Over jezelf mag je ontwijken, maar niet liegen. Over anderen mag je alles zeggen.")),
    (v.known.length > 0 || v.notes.length > 0 || v.picklocks > 0 || v.disguises > 0) && h("section", { class: "panel" },
      h("h2", {}, "Wat je weet en hebt"),
      h("ul", {},
        v.picklocks > 0 && h("li", {}, v.picklocks === 1 ? "1 loper" : `${v.picklocks} lopers`),
        v.disguises > 0 && h("li", {}, `${v.disguises === 1 ? "1 vermomming" : `${v.disguises} vermommingen`}, voor je volgende bezoek`),
        ...v.known.map((k) => h("li", {}, `${k.name} heet deze ronde ${k.codename}.`)),
        ...v.notes.map((n) => h("li", {}, n)))),
    v.log.length > 0 && h("section", { class: "panel" }, h("h2", {}, "Logboek"),
      h("ul", { class: "log" }, ...v.log.map((l) => h("li", {}, h("time", {}, clock(l.at)), " ", l.text)))),
    h("section", { class: "panel" }, h("h2", {}, "Stand"), ranking),
    h("details", { class: "panel" }, h("summary", {}, "Herstelcode en afmelden"),
      h("p", {}, "Andere telefoon of browser? Vul daar deze code in: ", h("strong", {}, v.recovery)),
      v.present && confirmButton("Ik ga naar huis", "Zeker weten?", () => void call("present", { present: false }))),
  ];
}

function render() {
  // Niet opnieuw tekenen als er niets veranderd is: scheelt springende knoppen
  const state = JSON.stringify([me && { ...me, now: 0 }, card, message, scanning, notifyState(), loadKit()]);
  if (state === shown) return;
  shown = state;
  $("#status").textContent = me && me.phase === "round" ? `Ronde ${me.round} van 3, tot ${clock(me.roundEndsAt)}` : "";
  $("#score").textContent = me ? `${me.chips !== null && me.phase !== "finished" ? `${chips(me.chips)}, ` : ""}${me.score} pt` : "";
  const parts = me ? [card && cardPanel(card), scanControl(), ...home(me)] : [...welcome(), card?.kind !== "game" && scanControl()];
  const bar = testBar();
  $("#app").replaceChildren(
    ...(bar ? [bar] : []),
    ...(message ? [h("p", { class: message.bad ? "message bad" : "message", role: "status" }, message.text)] : []),
    ...parts.filter((p): p is HTMLElement => !!p));
}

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
