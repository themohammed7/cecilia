import { local, pushRpc } from "./api";

const key = "cecilia:push";
function binding(): { owner: string; device: string } | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? undefined;
  } catch {
    return undefined;
  }
}
export function pushEnabled(owner: string) {
  return (
    !local &&
    binding()?.owner === owner &&
    "Notification" in window &&
    Notification.permission === "granted"
  );
}
export function expireMutes(owner: string) {
  const prefix = "muted:" + owner + ":";
  let changed = false;
  for (const k of Object.keys(localStorage)) {
    if (!k.startsWith(prefix)) continue;
    const t = Number(localStorage.getItem(k));
    if (t > 0 && t <= Date.now()) {
      localStorage.removeItem(k);
      changed = true;
    }
  }
  return changed;
}
function preferences(owner: string) {
  expireMutes(owner);
  const prefix = "muted:" + owner + ":";
  return {
    quiet: !!localStorage.getItem("quiet:" + owner),
    muted: Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length)),
  };
}
export function pushHelp() {
  const apple =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (
    apple &&
    !matchMedia("(display-mode: standalone)").matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  )
    return "On iPhone or iPad, open Cecilia in Safari, tap Share → Add to Home Screen, then launch it from that icon. Requires iOS 16.4 or later.";
  if (
    !isSecureContext ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  )
    return "Use Cecilia over HTTPS in Chrome on Android or from your iPhone Home Screen.";
  if (Notification.permission === "denied")
    return "Notifications are blocked. Allow them for Cecilia in your browser or phone settings, then reopen the app.";
  return "";
}
async function worker() {
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}
export async function closeCallAlert() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const alerts = await reg?.getNotifications({ tag: "cecilia-call" });
    alerts?.forEach((n) => n.close());
  } catch {
    /* Best effort on browsers without getNotifications. */
  }
}
function base64url(bytes: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export async function preparePush() {
  const registration = await worker();
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicKey = await crypto.subtle.exportKey("raw", pair.publicKey);
  const old = await registration.pushManager.getSubscription();
  return { registration, pair, publicKey, old };
}
export async function enablePush(
  owner: string,
  setup: Awaited<ReturnType<typeof preparePush>>,
) {
  // Called directly from a tap. Each installation uses its own Web Push
  // identity. No project-wide private signing key is bundled with the site.
  if (setup.old) await setup.old.unsubscribe();
  const sub = await setup.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: setup.publicKey,
  });
  try {
    const signing = {
      publicKey: base64url(setup.publicKey),
      privateKey: (await crypto.subtle.exportKey("jwk", setup.pair.privateKey))
        .d,
    };
    const device = await pushRpc("enable", {
      subscription: sub.toJSON(),
      signing,
      ...preferences(owner),
    });
    if (typeof device !== "string")
      throw Error("Unable to register this device.");
    localStorage.setItem(key, JSON.stringify({ owner, device }));
  } catch (err) {
    await sub.unsubscribe().catch(() => {});
    throw err;
  }
}
export async function disablePush(logout = false) {
  if (local || !binding()) return;
  const off = pushRpc("off");
  const stop = (async () => {
    const registration = await navigator.serviceWorker?.getRegistration();
    const sub = await registration?.pushManager.getSubscription();
    await sub?.unsubscribe();
    const items = await registration?.getNotifications();
    items?.forEach((n) => n.close());
  })();
  const [result, unsub] = await Promise.allSettled([off, stop]);
  if (!logout && result.status === "rejected" && unsub.status === "rejected")
    throw Error("Reconnect to disable notifications.");
  localStorage.removeItem(key);
}
export async function syncPush(owner: string) {
  const b = binding();
  if (local || !b) return false;
  if (!pushEnabled(owner)) {
    await disablePush(true);
    return false;
  }
  const reg = await worker();
  const sub = await reg.pushManager.getSubscription();
  if (
    sub &&
    (await pushRpc("sync", { device: b.device, ...preferences(owner) })) ===
      b.device
  )
    return true;
  await disablePush(true);
  return false;
}

export async function showAlert(body: string, tag: string) {
  if (!local && !binding()) return;
  if (!("Notification" in window) || Notification.permission !== "granted")
    return;
  const options = { body, tag, icon: "/icon-192.png", badge: "/icon-192.png" };
  try {
    if ("serviceWorker" in navigator) {
      await navigator.serviceWorker.register("/sw.js");
      const worker = await navigator.serviceWorker.ready;
      await worker.showNotification("Cecilia", options);
      return;
    }
    new Notification("Cecilia", options);
  } catch {
    /* Browser-level background restrictions may disable alerts. */
  }
}
