import type { CardView, MeView, MissionView, PlayerResponse } from "../game/views";
import { $, ApiError, clock, confirmButton, h, post } from "./dom";

const TOKEN = "nfcworld.speler";
const cardCode = location.pathname.match(/^\/k\/([a-z0-9]+)$/)?.[1] ?? null;

let me: MeView | null = null;
let card: CardView | null = null;
let message: { text: string; bad: boolean } | null = null;
let busy = false;
let shown = "";

const token = () => localStorage.getItem(TOKEN);

async function call(action: string, body: object = {}, keepCard = false) {
  if (busy) return;
  busy = true;
  try {
    const r = await post<PlayerResponse>(action, token(), body);
    if (r.token) localStorage.setItem(TOKEN, r.token);
    me = r.me;
    if (!keepCard) card = r.card;
    message = r.message ? { text: r.message, bad: false } : null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) localStorage.removeItem(TOKEN);
    message = { text: e instanceof Error ? e.message : String(e), bad: true };
  } finally {
    busy = false;
  }
  render();
}

/** Stil verversen; laat een half ingevuld veld met rust. */
async function refresh() {
  if (busy || document.hidden || !token() || !me) return;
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
    h("details", { class: "panel" },
      h("summary", {}, "Ik deed al mee"),
      form("Herstelcode", "Ga verder", { name: "herstelcode", maxlength: "10", autocapitalize: "characters" },
        (recovery) => void call("recover", { recovery }, true))),
  ];
}

// ---------- gescand kaartje ----------

function cardPanel(c: CardView): HTMLElement | null {
  const panel = (title: string, ...body: (Node | string | null | false)[]) =>
    h("section", { class: "panel scan" }, h("h2", {}, title), ...body);
  const wait = (t: number) => h("p", {}, `Je kunt het om ${clock(t)} weer proberen.`);

  switch (c.kind) {
    case "game": return null;
    case "ownPass": return panel("Dit is jouw pas", h("p", {}, "Laat hem alleen scannen door wie je juiste codenaam noemt."));
    case "ownVault": return panel("Dit is jouw kluis", h("p", {}, "Leg hem zichtbaar neer. Je logboek vertelt wie eraan zat."));
    case "unclaimed": {
      const what = c.card === "pass" ? "pas" : "kluis";
      return panel(`Vrije ${what}, nummer ${c.number}`,
        c.alreadyHasOne
          ? h("p", {}, `Je hebt al een ${what}. Deze is voor iemand anders.`)
          : h("button", { type: "button", click: () => void call("claim", { code: cardCode }) }, `Maak dit mijn ${what}`));
    }
    case "pass":
      if (!c.active) return panel(`De pas van ${c.owner}`, h("p", {}, "Er is nu geen ronde bezig."));
      return panel(`De pas van ${c.owner}`,
        c.blockedUntil ? wait(c.blockedUntil)
          : form("Welke codenaam noemde je?", "Haal de informatie op", { name: "codenaam", maxlength: "40" },
            (codename) => void call("pass", { code: cardCode, codename })));
    case "vault":
      if (!c.active) return panel(`De kluis van ${c.owner}`, h("p", {}, "Er is nu geen ronde bezig."));
      if (c.codename) return panel(`De kluis van ${c.owner}`, h("p", {}, "Codenaam deze ronde:"), h("p", { class: "codename" }, c.codename));
      return panel(`De kluis van ${c.owner}`,
        ...(c.blockedUntil ? [wait(c.blockedUntil)] : [
          h("p", {}, c.question),
          h("p", { class: "small" }, "Een fout antwoord verraadt je. Weet je het niet, loop dan rustig weg."),
          h("div", { class: "answers" }, ...c.options.map((answer) =>
            h("button", { type: "button", class: "quiet", click: () => void call("vault", { code: cardCode, answer }) }, answer))),
        ]),
        c.canPick && h("button", { type: "button", click: () => void call("vault", { code: cardCode, picklock: true }) }, "Gebruik je loper"));
    case "secret": return panel(c.first ? "Geheime kaart gevonden" : "Geheime kaart", h("p", {}, c.found));
  }
}

// ---------- eigen pagina ----------

function missionPanel(m: MissionView): HTMLElement {
  const title = { contact: "Leg contact", intercept: "Onderschep", search: "Zoek de geheime kaart" }[m.type];
  const body: (Node | string | null | false)[] = [];
  if (m.type === "contact") {
    body.push(
      h("p", {}, "Vind de agent met deze codenaam. Spreek diegene ermee aan en scan de pas."),
      h("p", { class: "codename" }, m.codename ?? ""),
      factList(m.facts),
      h("p", {}, "Het is een van deze gasten: ", h("strong", {}, (m.candidates ?? []).join(", ")), "."));
  } else if (m.type === "intercept") {
    body.push(
      h("p", {}, h("strong", {}, m.contactName ?? ""), " geeft vanavond informatie door. Achterhaal de codenaam, spreek diegene ermee aan en scan als eerste de pas."),
      h("p", { class: "small" }, "De codenaam zit in de kluis, en misschien kent een andere gast hem ook."),
      ...m.hints.map((t) => h("p", { class: "hint" }, t)),
      m.facts.length > 0 && factList(m.facts));
  } else {
    body.push(h("p", {}, "Ergens in huis ligt een kaart verstopt. Je aanwijzing:"), h("p", { class: "hint" }, m.place ?? ""));
  }
  if (m.done) body.unshift(h("p", { class: "stamp" }, `Voltooid, ${m.points} ${m.points === 1 ? "punt" : "punten"}`));
  if (m.rivalWasFirst) body.push(h("p", { class: "hint" }, "Iemand was je voor. Je kunt nog 1 punt verdienen."));
  if (m.nextHintAt) body.push(h("p", { class: "small" }, `Lukt het niet? Om ${clock(m.nextHintAt)} staat hier een extra hint.`));
  if (m.canReportGone) body.push(confirmButton("Contact is weg", "Zeker weten? Dit kan één keer", () => void call("gone", {}, true)));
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
    (!v.hasPass || !v.hasVault) && h("section", { class: "panel todo" }, h("h2", {}, "Pak je kaartjes"),
      h("p", {}, "Scan bij de deur ",
        !v.hasPass && !v.hasVault ? "een vrije pas en een vrije kluis" : !v.hasPass ? "nog een vrije pas" : "nog een vrije kluis", ".")),
    status(v),
    h("section", { class: "panel identity" },
      h("h2", {}, "Jouw geheime identiteit"),
      v.codename && h("p", { class: "codename" }, v.codename),
      factList(v.cover),
      h("p", { class: "small" }, "Noemt iemand je juiste codenaam? Dan laat je je pas scannen. Over jezelf mag je ontwijken, maar niet liegen. Over anderen mag je alles zeggen.")),
    (v.known.length > 0 || v.notes.length > 0 || v.picklocks > 0) && h("section", { class: "panel" },
      h("h2", {}, "Wat je weet en hebt"),
      h("ul", {},
        v.picklocks > 0 && h("li", {}, v.picklocks === 1 ? "1 loper" : `${v.picklocks} lopers`),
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
  const state = JSON.stringify([me && { ...me, now: 0 }, card, message]);
  if (state === shown) return;
  shown = state;
  $("#status").textContent = me && me.phase === "round" ? `Ronde ${me.round} van 3, tot ${clock(me.roundEndsAt)}` : "";
  $("#score").textContent = me ? `${me.score} pt` : "";
  const parts = me ? [card && cardPanel(card), ...home(me)] : welcome();
  $("#app").replaceChildren(
    ...(message ? [h("p", { class: message.bad ? "message bad" : "message", role: "status" }, message.text)] : []),
    ...parts.filter((p): p is HTMLElement => !!p));
}

void call(cardCode ? "scan" : "me", cardCode ? { code: cardCode } : {}).then(() => {
  // Een onbekend kaartje mag je eigen pagina niet verbergen
  if (!me && token() && message?.bad) {
    const problem = message;
    void call("me").then(() => { message = problem; render(); });
  }
});
setInterval(() => void refresh(), 30_000);
document.addEventListener("visibilitychange", () => void refresh());
