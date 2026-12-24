// No conversation data, application shell or API responses are cached.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

async function preview(owner, peer, created) {
  if (!owner || !peer || typeof MessageChannel === "undefined") return "";
  try {
    const tabs = await self.clients.matchAll({ type: "window" });
    const tab = tabs.find((t) => new URL(t.url).pathname === "/");
    if (!tab) return "";
    const pipe = new MessageChannel();
    try {
      return await new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(""), 650);
        pipe.port1.onmessage = (e) => {
          clearTimeout(timeout);
          resolve(typeof e.data === "string" ? e.data.slice(0, 170) : "");
        };
        tab.postMessage({ type: "cecilia-preview", owner, peer, created }, [
          pipe.port2,
        ]);
      });
    } finally {
      pipe.port1.close();
    }
  } catch {
    return "";
  }
}
self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = {};
  }
  const { kind, owner, peer, created } = payload || {};
  const call = kind === "voice" || kind === "video";
  const expired = Date.now() - Date.parse(created) > 40000;
  const test = kind === "test";
  const body = call
    ? (expired ? "Missed " : "Incoming ") +
      kind +
      " call" +
      (expired ? "" : ". Tap to open Cecilia.")
    : test
      ? "Notifications are working on this device."
      : "New private message";
  // iOS requires a visible notification for every Web Push event.
  event.waitUntil(
    (async () => {
      const text =
        kind === "message" ? await preview(owner, peer, created) : "";
      const options = {
        body: text || body,
        icon: "/icon-192.png",
        tag: call
          ? "cecilia-call"
          : test
            ? "cecilia-test"
            : "cecilia-chat-" + peer,
        data: { owner, peer },
        ...(call && !expired
          ? { renotify: true, vibrate: [250, 120, 250, 120, 250] }
          : {}),
      };
      const actions =
        kind === "message"
          ? [{ action: "reply", title: "Reply in Cecilia" }]
          : call && !expired
            ? [{ action: "open", title: "Open call" }]
            : [];
      if (actions.length)
        try {
          await self.registration.showNotification("Cecilia", {
            ...options,
            actions,
          });
          return;
        } catch {}
      await self.registration.showNotification("Cecilia", options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const { owner, peer } = event.notification.data || {};
      const reply = event.action === "reply";
      const target = new URL("/", self.location.origin);
      if (owner && peer)
        target.hash = new URLSearchParams({
          alert: owner,
          peer,
          ...(reply ? { reply: "1" } : {}),
        });
      for (const tab of tabs) {
        if (new URL(tab.url).pathname !== "/") continue;
        try {
          await tab.focus();
          tab.postMessage({ type: "cecilia-open", owner, peer, reply });
          return;
        } catch {
          /* The window was discarded or closed. */
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
