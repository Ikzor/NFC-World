// Regie: links alle kaartjes, in het midden de telefoon van een speler, rechts wie er zijn en wat er loopt.
import type { AdminView } from "../game/views";
import { clock, confirmButton, h, some } from "./dom";
import { scanCode, startEmbedded } from "./play";
import { act, cardName, state, token, type CardRow } from "./state";

/** Wie je nu speelt */
let current: string | null = null;
const screen = h("div", { class: "screen" });
const title = h("div", { class: "phone-title" });
/** De telefoon van de gekozen speler. Eén element, want hij verhuist mee naar de editor. */
export const phone = h("div", { class: "phone" }, title, screen);
let embedded: ((player: string | null) => void) | null = null;

export const currentPlayer = () => current;
export function choosePlayer(id: string | null) {
  current = id;
  state.render();
}

/** Zet de goede speler op de telefoon en haalt de laatste stand op */
export function updatePhone(v: AdminView) {
  const players = v.game?.players ?? [];
  if (!players.some((p) => p.id === current)) current = players.find((p) => p.test)?.id ?? players[0]?.id ?? null;
  const p = players.find((x) => x.id === current);
  title.replaceChildren(...(p ? [h("strong", {}, p.name), h("a", { href: `/#als=${p.id}`, target: "_blank" }, "Groot openen")] : [h("span", {}, "Nog geen speler")]));
  // Wat je op de telefoon doet, verandert ook de rest van dit scherm
  embedded ??= startEmbedded(screen, token, () => void act("state"));
  embedded(current);
}

export function playerPicker(v: AdminView): Node {
  const players = v.game?.players ?? [];
  const pick = h("select", { "aria-label": "Speler", change: () => choosePlayer(pick.value) },
    ...players.map((p) => h("option", { value: p.id, selected: p.id === current }, p.name)));
  return pick;
}

/** Laat een gebeurtenis gebeuren, of zet hem terug */
export const eventButton = (e: AdminView["happenings"][number], cls: string) => {
  const set = (on: boolean) => void act("setEvent", { id: e.id, on, player: current });
  const b = e.happenedAt ? h("button", { type: "button", class: cls, title: "Zet terug", click: () => set(false) }, cls === "tile" ? e.name : "Zet terug op nog niet gebeurd")
    : confirmButton(cls === "tile" ? e.name : "Laat het nu gebeuren", "Nu laten gebeuren?", () => set(true), cls);
  if (cls === "tile") b.setAttribute("aria-pressed", e.happenedAt ? "true" : "false");
  return b;
};

const GROUPS: [string, CardRow["kind"][]][] = [
  ["Locaties", ["place"]], ["Voorwerpen", ["prop"]], ["ID-kaarten", ["pass"]], ["Geheime kaarten", ["secret"]], ["Deur", ["game", "door"]],
];

async function setUp(v: AdminView) {
  // Wie al kaartjes heeft, maakt zijn eigen locaties
  const first = v.cards.length === 0;
  if (!(await act("createSet"))) return;
  if (first && !(await act("addPlaces"))) return;
  for (const s of state.view!.spots.filter((x) => !x.now && !x.gone)) if (!(await act("addProp", { name: s.name.slice(0, 30), spot: s.id }))) return;
  if (!state.view!.game && !(await act("newGame"))) return;
  await act("addTesters", { count: 4 });
}

function cardsColumn(v: AdminView): HTMLElement[] {
  const me = v.game?.players.find((p) => p.id === current);
  const groups = GROUPS.map(([name, kinds]) => {
    const cards = v.cards.filter((c) => kinds.includes(c.kind) && c.enabled !== false);
    return cards.length > 0 && h("section", { class: `group ${kinds[0]}` }, h("h3", {}, name),
      h("div", { class: "tiles" }, ...cards.map((c) =>
        h("button", { type: "button", class: "tile", disabled: !me, title: "Scan", click: () => scanCode(c.code) },
          c.kind === "pass" ? c.owner ?? `Vrij (${c.number})` : cardName(c)))));
  });
  const items = !!me && v.items.length > 0 && h("section", { class: "group item" }, h("h3", {}, `Spullen van ${me.name}`),
    h("div", { class: "tiles" }, ...v.items.map((i) => {
      const has = me.items.includes(i.id);
      return h("button", { type: "button", class: "tile", "aria-pressed": has ? "true" : "false", title: has ? "Pak af" : "Geef",
        click: () => void act("setItem", { player: me.id, item: i.id, on: !has }) }, `${i.icon ? `${i.icon} ` : ""}${i.name}${i.hidden ? " (geheim)" : ""}`);
    })));
  const teams = !!me && v.teams.length > 0 && h("section", { class: "group item" }, h("h3", {}, `Team van ${me.name}`),
    h("div", { class: "tiles" }, ...v.teams.map((t) => h("button", { type: "button", class: "tile", "aria-pressed": me.team === t.id ? "true" : "false",
      click: () => void act("setTeam", { player: me.id, team: me.team === t.id ? null : t.id }) }, t.name))));
  const events = v.happenings.length > 0 && h("section", { class: "group item" }, h("h3", {}, "Gebeurtenissen"),
    h("div", { class: "tiles" }, ...v.happenings.map((e) => eventButton(e, "tile"))));
  return some<HTMLElement>(h("h2", {}, "Klik om te scannen"), ...groups, events, teams, items);
}

function sideColumn(v: AdminView): HTMLElement[] {
  const g = v.game;
  if (!g) return [];
  const running = v.runs.filter((r) => r.running);
  const over = v.runs.filter((r) => !r.running).slice(0, 8);
  const testers = g.players.filter((p) => p.test).length;
  const STATE = { wait: "komt om", open: "tot", done: "gelukt", failed: "mislukt", dropped: "weggegooid", closed: "vervallen" };
  const run = (r: AdminView["runs"][number]) => h("details", { class: "run", open: r.running },
    h("summary", {}, h("strong", {}, r.name), r.test && h("span", { class: "small" }, " test")),
    h("p", { class: "small" }, r.people.map((p) => `${p.role}: ${p.name}`).join(", ")),
    ...r.quests.map((q) => h("div", { class: `run-quest ${q.state}` },
      h("div", {}, h("strong", {}, q.title), h("span", { class: "small" }, ` ${q.player}, ${q.state === "wait" ? `${STATE.wait} ${clock(q.at)}`
        : q.state === "open" ? (q.until ? `${STATE.open} ${clock(q.until)}` : "bezig") : STATE[q.state]}`)),
      q.state === "open" && h("div", { class: "buttons" },
        ...(q.options.length > 0 ? q.options : [{ id: "done", text: "Laat lukken" }]).map((o) =>
          h("button", { type: "button", class: "small-button quiet", click: () => void act("forceQuest", { id: q.id, key: o.id }) }, o.text)),
        h("button", { type: "button", class: "small-button quiet", click: () => void act("forceQuest", { id: q.id, key: "failed" }) }, "Laat mislukken")))),
    r.running && confirmButton("Stop deze lijn", "Zeker weten?", () => void act("stopRun", { id: r.id }), "small-button quiet"));
  return some<HTMLElement>(
    h("h2", {}, "Klik wie je bent"),
    h("div", { class: "people" }, ...g.players.map((p) => h("button", { type: "button", class: "person", "aria-pressed": p.id === current ? "true" : "false", click: () => choosePlayer(p.id) },
      h("strong", {}, p.name), h("span", {}, some(p.test && "test", !p.present && "weg", p.open > 0 && `${p.open} open`).join(", "))))),
    testers < 4 && h("button", { type: "button", class: "quiet", click: () => void act("addTesters", { count: testers + 1 }) }, "Testspeler erbij"),
    h("h2", {}, "Wat er loopt"),
    h("div", { class: "row" },
      h("span", { class: "small" }, g.talk ? "De dossiers zijn open." : g.nextRound ? `Volgende ronde om ${clock(g.nextRound)}.` : "Nieuwe lijnen komen niet vanzelf."),
      !g.talk && h("button", { type: "button", class: "small-button", click: () => void act("roundNow") }, "Deel nu rond")),
    ...running.map(run), running.length === 0 && h("p", {}, "Nog niets."),
    over.length > 0 && h("h3", {}, "Afgelopen"), ...over.map(run));
}

const left = h("div", { class: "column cards-column" });
const middle = h("div", { class: "column phone-column" });
const right = h("div", { class: "column side-column" });
const stage = h("div", { class: "stage" }, left, middle, right);
let drawn = "";

export function stageTab(v: AdminView): HTMLElement {
  if (!v.game || v.cards.length === 0 || v.game.players.length === 0) return h("section", { class: "panel start" }, h("h2", {}, "Nog niets om te regisseren"),
    h("p", {}, "Zet met één klik alle kaartjes, een spel en vier testspelers klaar."),
    h("button", { type: "button", click: () => void setUp(v) }, "Zet alles klaar"));
  updatePhone(v);
  if (phone.parentElement !== middle) middle.replaceChildren(phone);
  const now = JSON.stringify([current, { ...v, now: 0, lines: 0 }]);
  if (now !== drawn) {
    drawn = now;
    // Dicht wat je zelf dichtklapte
    const closed = new Set([...right.querySelectorAll("details:not([open]) > summary")].map((s) => s.textContent));
    left.replaceChildren(...cardsColumn(v) as Node[]);
    right.replaceChildren(...sideColumn(v) as Node[]);
    for (const d of right.querySelectorAll("details")) if (closed.has(d.querySelector("summary")!.textContent)) d.open = false;
  }
  return stage;
}
