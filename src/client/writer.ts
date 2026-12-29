// Vensters om kaartjes te schrijven, te controleren en leeg te maken
import { $, h } from "./dom";
import { readTags, wipeTag, writeUrl, type TagInfo } from "./nfc";
import { act, cardName, cardUrl, state, type CardRow } from "./state";
import { judgeTag } from "./wipe";

/** Schrijft de kaartjes één voor één; tussen twee kaartjes is altijd een tik nodig. */
export function writeCards(queue: CardRow[]) {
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

export function checkCards() {
  const abort = new AbortController();
  const dialog = $("#writer") as HTMLDialogElement;
  dialog.onclose = () => abort.abort();
  const result = h("p", { class: "pulse" }, "Hou een kaartje tegen de achterkant van je telefoon");
  dialog.replaceChildren(h("h2", {}, "Kaartje controleren"), result,
    h("button", { type: "button", class: "quiet", click: () => dialog.close() }, "Klaar"));
  dialog.showModal();
  const say = (text: string) => { result.className = "hint"; result.textContent = text; };
  readTags(abort.signal, (tag) => {
    const found = state.view?.cards.find((c) => tag.url === cardUrl(c));
    const oldAddress = state.view?.cards.find((c) => tag.url?.endsWith(`/k/${c.code}`));
    if (found) say(`Dit is ${cardName(found)}. Hij werkt.`);
    else if (oldAddress) say(`Dit is ${cardName(oldAddress)}, maar met een oud webadres. Schrijf hem opnieuw.`);
    else if (tag.empty) say("Dit is een leeg NFC-kaartje. Het is te lezen en waarschijnlijk te beschrijven.");
    else say(`Dit is een NFC-kaartje met iets anders erop${tag.url ? `: ${tag.url}` : "."}`);
  }, () => say("Er is een kaartje, maar deze telefoon kan het niet lezen. Het type past waarschijnlijk niet."))
    .catch((e: unknown) => say(e instanceof Error ? e.message : String(e)));
}

/** Automatisch: wist elk inactief kaartje meteen. Anders: één kaartje, na bevestiging. */
export async function wipeCards(automatic: boolean) {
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
    if (busy || !state.view || abort.signal.aborted) return;
    const verdict = judgeTag(tag, state.view, location.origin);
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

