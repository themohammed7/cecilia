import { useLayoutEffect, useRef } from "react";

// Browser history holds opaque positions only. The pages belong to this
// Messenger instance and cannot be restored after a sign-out or reload.
type Page = { tab: string; peer: string | null };
type Visit = { page: Page; previous?: string };
type Actions = {
  restore: (page: Page) => void;
  backAtHome: () => void;
  locked: boolean;
  dismissFilter: () => boolean;
};

function dismissLayer() {
  const dialog = Array.from(
    document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
  ).at(-1);
  if (dialog) {
    if (!dialog.classList.contains("call"))
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    return true;
  }
  for (const item of ["recording", "picker", "attachment", "reply", "search"]) {
    const button = document.querySelector<HTMLButtonElement>(
      '[data-close-on-back="' + item + '"]',
    );
    if (button) {
      button.click();
      return true;
    }
  }
  return false;
}

export function usePageHistory(
  tab: string,
  peer: string | null,
  actions: Actions,
) {
  const latest = useRef(actions);
  const current = useRef("");
  const visits = useRef(new Map<string, Visit>());
  useLayoutEffect(() => {
    latest.current = actions;
  });
  useLayoutEffect(() => {
    const previous = current.current;
    const active = visits.current.get(previous);
    if (active && active.page.tab === tab && active.page.peer === peer) return;
    const key = crypto.randomUUID();
    const visit = { page: { tab, peer }, previous: previous || undefined };
    if (!previous) {
      // A fresh launch gets one home step. Never grow history on refresh.
      const existing = window.history.state?.cecilia;
      if (existing) window.history.replaceState({ cecilia: key }, "");
      else {
        window.history.replaceState({ ceciliaHome: true }, "");
        window.history.pushState({ cecilia: key }, "");
      }
    } else if (latest.current.locked) {
      window.history.replaceState({ cecilia: key }, "");
    } else {
      window.history.pushState({ cecilia: key }, "");
    }
    visits.current.set(key, visit);
    if (visits.current.size > 150)
      visits.current.delete(visits.current.keys().next().value!);
    current.current = key;
  }, [tab, peer]);

  useLayoutEffect(() => {
    const back = (event: PopStateEvent) => {
      const api = latest.current;
      const dest = event.state?.cecilia as string | undefined;
      const visit = dest ? visits.current.get(dest) : undefined;
      if (api.locked) return;
      if (dismissLayer() || api.dismissFilter()) {
        // Android may already have handled a native dialog via 'cancel'.
        // A browser Back with an open layer consumes just that layer.
        window.history.pushState({ cecilia: current.current }, "");
        return;
      }
      if (visit && dest) {
        current.current = dest;
        api.restore(visit.page);
        return;
      }
      // A prior session is never a source of contacts, dialogs or roles.
      const home = { tab: "Chats", peer: null };
      const screen = visits.current.get(current.current)?.page;
      if (screen?.tab === "Chats" && !screen.peer) {
        api.backAtHome();
      } else {
        const key = crypto.randomUUID();
        visits.current.set(key, { page: home });
        current.current = key;
        window.history.pushState({ cecilia: key }, "");
        api.restore(home);
      }
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  return function previousPage(fallback: () => void, listOnly = false) {
    const prev = visits.current.get(current.current)?.previous;
    const target = prev && visits.current.get(prev);
    if (
      target &&
      (!listOnly || target.page.peer === null) &&
      window.history.state?.cecilia === current.current
    )
      window.history.back();
    else fallback();
  };
}
