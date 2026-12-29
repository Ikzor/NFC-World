import { TEXT_KEYS, TEXTS, type TextKey } from "../game/content";
import type { AdminView } from "../game/views";
import { cardsTab, passesShort } from "./cards";
import { $, confirmButton, h, post, some, VERSION } from "./dom";
import { editorBusy, linesTab } from "./editor";
import { stageTab } from "./stage";
import { act, setToken, state, token } from "./state";

type Tab = "stage" | "lines" | "cards" | "game" | "story";
const TABS: Record<Tab, string> = { stage: "Regie", lines: "Lijnen", cards: "Kaartjes", game: "Spel", story: "Verhaal" };
/** Op een telefoon is Kaartjes het handigst: daar schrijf je ze mee */
let tab: Tab = matchMedia("(min-width: 900px)").matches ? "stage" : "cards";

function login(): HTMLElement {
  const input = h("input", { type: "password", required: true, autocomplete: "current-password" });
  return h("form", {
    class: "panel",
    submit: async (e) => {
      e.preventDefault();
      try {
        const r = await post<{ token: string }>("admin/login", null, { password: input.value });
        setToken(r.token);
        await act("state");
      } catch (err) {
        state.error = err instanceof Error ? err.message : String(err);
        state.render();
      }
    },
  }, h("h2", {}, "Beheer"), h("label", {}, "Wachtwoord", input), h("button", { type: "submit" }, "Log in"));
}

// ---------- spel ----------

const PINGS = { text: "Een eigen bericht", hint: "Een hint voor iedereen" };
const EMPTY = { kind: "text" as keyof typeof PINGS, text: "", at: "", minutes: "60", times: "0" };
/** Half ingevuld formulier; de pagina ververst zichzelf af en toe */
let draft = { ...EMPTY };

async function sendPing(at: number | null) {
  const { kind, text } = draft;
  const times = Number(draft.times);
  if (!(await act("addPing", { kind, text, at, minutes: times > 0 ? Number(draft.minutes) : null, times }))) return;
  draft = { ...EMPTY };
  state.render();
  // Even later staat er hoeveel telefoons bereikt zijn
  if (at === null) setTimeout(() => { if (!draft.text) void act("state"); }, 3000);
}

function pingsPanel(g: NonNullable<AdminView["game"]>): HTMLElement {
  const present = g.players.filter((p) => p.present);
  const reachable = present.filter((p) => p.reachable).length;
  const kind = h("select", { change: () => { draft.kind = kind.value as keyof typeof PINGS; state.render(); } },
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
  return h("section", { class: "panel" }, h("h2", {}, "Bericht aan iedereen"),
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

const EVERY = [0, 15, 30, 60];

function gameTab(v: AdminView): (HTMLElement | false | null)[] {
  const g = v.game;
  const newGame = () => void act("newGame");
  const every = h("select", { change: () => void act("setEvery", { minutes: Number(every.value) }) },
    ...[...new Set([...EVERY, v.every])].sort((a, b) => a - b).map((n) => h("option", { value: n, selected: n === v.every }, n === 0 ? "Niet vanzelf" : `Om de ${n} minuten`)));
  return [
    g && h("section", { class: "panel" },
      h("h2", {}, g.talk ? "De dossiers zijn open" : "Het spel loopt"),
      g.talk && h("p", {}, "Iedereen mag alles laten zien. Scannen kan gewoon nog."),
      passesShort(v) > 0 && h("p", { class: "hint" }, `${passesShort(v)} zonder ID-kaart. Maak er bij Kaartjes een paar bij.`),
      g.talk ? h("button", { type: "button", class: "quiet", click: () => void act("setTalk", { talk: false }) }, "Sluit de dossiers weer")
        : confirmButton("Open de dossiers om na te praten", "Alle opdrachten vervallen. Zeker?", () => void act("setTalk", { talk: true }))),
    h("section", { class: "panel" }, h("h2", {}, "Nieuwe opdrachten"),
      h("label", {}, "Hoe vaak", every),
      h("p", { class: "small" }, "Alleen voor wie er minder dan 4 heeft.")),
    g && pingsPanel(g),
    g && h("section", { class: "panel" }, h("h2", {}, `${g.players.length} spelers`),
      g.players.length === 0 && h("p", {}, "Laat iedereen de gamekaart scannen."),
      h("ul", { class: "players" }, ...g.players.map((p) => h("li", {},
        h("details", {},
          h("summary", {}, h("strong", {}, p.name),
            h("span", { class: "small" }, some(!p.present && "afgemeld", !p.hasPass && "geen ID-kaart", !p.reachable && !p.test && "geen meldingen").map((t) => `, ${t}`).join(""))),
          h("p", {}, "Herstelcode: ", h("strong", {}, p.recovery)),
          h("div", { class: "buttons" },
            h("button", { type: "button", class: "quiet", click: () => void act("setPresent", { id: p.id, present: !p.present }) }, p.present ? "Meld af" : "Doet weer mee"),
            confirmButton("Maak kaartjes vrij", "Afmelden en vrijgeven?", () => void act("releaseCards", { id: p.id })))))))),
    h("section", { class: "panel" }, h("h2", {}, "Nieuw spel"),
      g ? confirmButton("Begin een nieuw spel", "Alle spelers en dossiers wissen?", newGame)
        : h("button", { type: "button", click: newGame }, "Begin het spel")),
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
    state.render();
  } }, h("h2", {}, "Het verhaal"),
    h("p", {}, "Alles hier kun je op elk moment veranderen, ook midden op de avond. Een andere afzender geldt vanaf de volgende opdracht; wat al ondertekend is, blijft zo."),
    h("p", { class: "small" }, "Maak een veld leeg om de oude tekst terug te krijgen. {naam} wordt vervangen door een naam. De tekst van een locatie of een verstopt kaartje vul je in bij Kaartjes."),
    ...TEXT_KEYS.map(field),
    h("button", { type: "submit" }, "Bewaar het verhaal"))];
}

let drawn: Tab | null = null;
function render() {
  const app = $("#app");
  const { view, error } = state;
  const opened = new Set(drawn === tab ? [...app.querySelectorAll("details[open] > summary")].map((s) => s.textContent) : []);
  drawn = tab;
  app.className = view && (tab === "stage" || tab === "lines") ? "wide" : "";
  const parts: (HTMLElement | false | null)[] = [];
  if (!view) parts.push(login());
  else {
    parts.push(h("nav", {}, ...(Object.keys(TABS) as Tab[]).map((id) =>
      h("button", { type: "button", "aria-pressed": tab === id ? "true" : "false", click: () => { tab = id; state.error = ""; render(); } }, TABS[id]))));
    if (tab === "stage") parts.push(stageTab(view));
    else if (tab === "lines") parts.push(linesTab(view));
    else parts.push(...(tab === "cards" ? cardsTab(view) : tab === "game" ? gameTab(view) : storyTab(view)));
  }
  if (error) parts.splice(view ? 1 : 0, 0, h("p", { class: "message bad", role: "status" }, error));
  // Wat al op zijn plek staat, blijft staan: zo houdt de telefoon in beeld zijn invoer
  const wanted = some<HTMLElement>(...parts);
  for (const old of [...app.children]) if (!wanted.includes(old as HTMLElement)) old.remove();
  wanted.forEach((el, i) => { if (app.children[i] !== el) app.insertBefore(el, app.children[i] ?? null); });
  for (const d of app.querySelectorAll("details")) if (opened.has(d.querySelector("summary")?.textContent ?? "")) d.open = true;
}

$("#version").textContent = VERSION;
state.render = render;
if (token()) void act("state");
else render();
// Bijhouden wat er gebeurt, maar niet terwijl iemand iets invult
setInterval(() => {
  const typing = document.querySelector("dialog[open]") || document.activeElement?.matches("input, select, textarea")
    || (tab !== "stage" && document.querySelector("#app details[open]"));
  if (state.view && tab !== "cards" && tab !== "story" && !(tab === "lines" && editorBusy()) && !document.hidden && !typing) void act("state");
}, 10_000);
