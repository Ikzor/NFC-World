// Wat alle onderdelen van beheer delen: de laatste stand van de server en de manier om iets te doen
import type { AdminView } from "../game/views";
import { ApiError, post } from "./dom";

const TOKEN = "nfcworld.beheer";
export type CardRow = AdminView["cards"][number];
export type PlayerRow = NonNullable<AdminView["game"]>["players"][number];
export const KIND = { game: "Gamekaart", pass: "ID-kaart", secret: "Geheime kaart", place: "Locatie", door: "Uitlogkaart", prop: "Voorwerp" } as const;

export const state: { view: AdminView | null; error: string; /** Tekent alles opnieuw */ render: () => void } = { view: null, error: "", render: () => {} };

export const token = () => localStorage.getItem(TOKEN);
export const setToken = (t: string) => localStorage.setItem(TOKEN, t);
export const cardName = (c: CardRow) => c.kind === "place" || c.kind === "prop" ? c.name!
  : ((c.kind === "game" || c.kind === "door") && c.number === 1 ? KIND[c.kind] : `${KIND[c.kind]} ${c.number}`);
export const cardUrl = (c: CardRow) => `${location.origin}/k/${c.code}`;

/** quiet: bewaren tijdens het typen, zonder het scherm opnieuw te tekenen */
export async function act(action: string, body: object = {}, quiet = false): Promise<boolean> {
  let ok = true;
  try {
    state.view = await post<AdminView>(`admin/${action}`, token(), body);
    state.error = "";
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) { localStorage.removeItem(TOKEN); state.view = null; quiet = false; }
    state.error = e instanceof Error ? e.message : String(e);
    ok = false;
  }
  if (!quiet) state.render();
  return ok;
}
