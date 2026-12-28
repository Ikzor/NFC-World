import { h } from "./dom";

type State = "on" | "ask" | "blocked" | "iphone" | "none";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isApplePhone = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
/** Geopend vanaf het beginscherm */
export const isInstalled = () => matchMedia("(display-mode: standalone)").matches;

export function notifyState(): State {
  if (!supported()) return isApplePhone() && !isInstalled() ? "iphone" : "none";
  return Notification.permission === "granted" ? "on" : Notification.permission === "denied" ? "blocked" : "ask";
}

const bytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Geeft het pushadres van deze browser, en maakt dat zo nodig aan */
export async function subscribe(key: string): Promise<{ endpoint: string; p256dh: string; auth: string }> {
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const wanted = bytes(key);
  let sub = await pushManager.getSubscription();
  const current = sub?.options.applicationServerKey;
  if (sub && current && String(new Uint8Array(current)) !== String(wanted)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  const { p256dh, auth } = sub.toJSON().keys as { p256dh: string; auth: string };
  return { endpoint: sub.endpoint, p256dh, auth };
}

/** Een iPhone opent kaartjes altijd in Safari; dat beginscherm en Safari elkaar niet kennen, moet de speler weten. */
export function iphoneNote(player: { name: string; reachable: boolean } | null): HTMLElement | false {
  if (!isApplePhone()) return false;
  const check = (ok: boolean, yes: string, no: string) => h("li", {}, ok ? `✓ ${yes}` : `✗ ${no}`);
  return h("div", { class: "small checks" }, h("p", {}, "Scannen opent Safari. Dat hoort zo."),
    h("ul", {},
      check(!!player, `Je bent aangemeld als ${player?.name}.`, `Je bent hier nog niet aangemeld. Speelde je al ${isInstalled() ? "in Safari" : "vanaf je beginscherm"}? Vul dan hieronder je herstelcode in.`),
      player && check(player.reachable, "Meldingen staan aan.", "Meldingen staan uit. Dat mag. Aanzetten kan via het menu.")));
}

export function notifyPanel(recovery: string, reachable: boolean, enable: () => void): HTMLElement | false {
  switch (notifyState()) {
    case "ask": return h("section", { class: "panel todo" }, h("h2", {}, "Blijf bereikbaar"),
      h("p", {}, "Af en toe krijgt iedereen tegelijk een geheim bericht op de telefoon."),
      h("button", { type: "button", click: enable }, "Zet meldingen aan"));
    case "blocked": return h("p", { class: "small" },
      "Meldingen staan uit voor deze site. Zet ze aan bij de instellingen van je telefoon of browser. Berichten komen ook hier op de pagina.");
    case "iphone": return !reachable && h("details", { class: "panel" }, h("summary", {}, "Meldingen op je iPhone"),
      h("ol", {},
        h("li", {}, "Tik op Deel en kies “Zet op beginscherm”."),
        h("li", {}, "Open het spel vanaf je beginscherm."),
        h("li", {}, "Tik op “Ik deed al mee” en vul deze code in: ", h("strong", {}, recovery)),
        h("li", {}, "Tik op “Zet meldingen aan”.")),
      h("p", { class: "small" }, "Dit werkt vanaf iOS 16.4. Zonder meldingen staan de berichten gewoon op deze pagina."));
    default: return false;
  }
}
