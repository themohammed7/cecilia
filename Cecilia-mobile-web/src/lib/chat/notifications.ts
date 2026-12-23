export async function showAlert(body: string, tag: string) {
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
