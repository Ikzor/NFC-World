// Testen met één telefoon: de beheerpagina zet hier testspelers klaar, de spelpagina wisselt ertussen.
export const PLAYER_TOKEN = "nfcworld.speler";
const KEY = "nfcworld.test";

export interface TestKit {
  /** Sleutel van de speler die deze telefoon zelf al was */
  own: string | null;
  /** Naam van de gekozen testspeler, of null voor jezelf */
  active: string | null;
  players: { name: string; token: string }[];
  cards: { name: string; code: string }[];
}

export function loadKit(): TestKit | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as TestKit | null;
  } catch {
    return null;
  }
}
const save = (kit: TestKit) => localStorage.setItem(KEY, JSON.stringify(kit));

const useToken = (token: string | null) =>
  token ? localStorage.setItem(PLAYER_TOKEN, token) : localStorage.removeItem(PLAYER_TOKEN);

/** Het token van de eigen speler, ook als er nu een testspeler actief is */
const ownToken = () => {
  const kit = loadKit();
  return kit?.active ? kit.own : localStorage.getItem(PLAYER_TOKEN);
};

export function startKit(players: TestKit["players"], cards: TestKit["cards"]) {
  const own = ownToken();
  useToken(own);
  save({ own, active: null, players, cards });
}

export function switchTo(name: string | null) {
  const kit = loadKit();
  if (!kit) return;
  const own = ownToken();
  useToken(name ? kit.players.find((p) => p.name === name)?.token ?? null : own);
  save({ ...kit, own, active: name });
}

export function stopKit() {
  useToken(ownToken());
  localStorage.removeItem(KEY);
}
