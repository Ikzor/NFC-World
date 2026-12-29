// Proefversie zonder server: het hele spel draait in deze browser, met dezelfde spelregels. Alleen voor beheer.
import { adminAction, HttpError, playerAction, type Body } from "../api";
import { admin, emptyWorld, GameError, publicTexts, releasePings, upgrade, type WorldState } from "../game/engine";
import { useTransport } from "./dom";
import { setToken } from "./state";

const KEY = "nfcworld.proef";
/** Uit het bestand dat je aan demo.mjs meegaf */
declare const __STORY__: { lines?: unknown[] } | null;

function first(): string {
  const world = upgrade(emptyWorld(), { now: Date.now(), rand: Math.random });
  if (__STORY__) admin.importLines(world, __STORY__);
  return JSON.stringify(world);
}
let stored = localStorage.getItem(KEY) ?? first();

useTransport(async (path, _token, body, as) => {
  const ctx = { now: Date.now(), rand: Math.random };
  const world = upgrade(JSON.parse(stored) as WorldState, ctx);
  try {
    releasePings(world, ctx);
    const data = path.startsWith("admin/") ? adminAction(path.slice(6), body as Body, world, ctx)
      : { ...playerAction(path, body as Body, { as: as ?? "" }, world, ctx), pushKey: "", texts: publicTexts(world) };
    for (const p of world.game?.pings ?? []) p.sent ||= p.at <= ctx.now;
    stored = JSON.stringify(world);
    try { localStorage.setItem(KEY, stored); } catch { /* dan onthoudt de proefversie het alleen zolang hij openstaat */ }
    return { status: 200, data: JSON.parse(JSON.stringify(data)) };
  } catch (e) {
    if (e instanceof GameError) return { status: 409, data: { error: e.message } };
    if (e instanceof HttpError) return { status: e.status, data: { error: e.message } };
    throw e;
  }
});
setToken("proef");
await import("./admin");
