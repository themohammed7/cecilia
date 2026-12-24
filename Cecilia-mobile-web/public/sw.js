// No conversation data, application shell or API responses are cached.
self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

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
    self.registration.showNotification("Cecilia", {
      body,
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
    }),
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
      const target = new URL("/", self.location.origin);
      if (owner && peer)
        target.hash = new URLSearchParams({ alert: owner, peer });
      for (const tab of tabs) {
        if (new URL(tab.url).pathname !== "/") continue;
        try {
          await tab.focus();
          tab.postMessage({ type: "cecilia-open", owner, peer });
          return;
        } catch {
          /* The window was discarded or closed. */
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
