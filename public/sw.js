// Toont meldingen, ook als het spel niet open is.
const pages = () => self.clients.matchAll({ type: "window", includeUncontrolled: true })
  .then((all) => all.filter((c) => new URL(c.url).pathname !== "/beheer"));

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data.json();
  } catch { /* dan een algemene tekst */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification("Bericht van de Dienst", {
      body: data.text ?? "Er is nieuws. Open het spel.",
      tag: data.id, icon: "/icon-192.png", badge: "/badge.png", vibrate: [200, 100, 200],
    }),
    pages().then((all) => all.forEach((c) => c.postMessage("ping"))),
  ]));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(pages().then((all) => (all[0] ? all[0].focus() : self.clients.openWindow("/"))));
});
