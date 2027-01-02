"use client";

// A page that has sub-pages in the header but, in one state, is a single page
// (Commerce once its account ended: the debt, at every address) says so here,
// and the header drops those sub-pages from its bar (MESITA-7676). Partner's
// Card and Google are no part of the account, so they stay (MESITA-8162, MESITA-8255). The header is the layout's and
// the state is the page's read, so the page tells it.

import { useEffect, useSyncExternalStore } from "react";

let hidden = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const set = (v: boolean) => {
  if (hidden === v) return;
  hidden = v;
  for (const fn of listeners) fn();
};

export function useSubPagesHidden(): boolean {
  return useSyncExternalStore(subscribe, () => hidden, () => false);
}

/** Rendered by a page while its own sub-pages are one page. */
export function HideSubPages() {
  useEffect(() => {
    set(true);
    return () => set(false);
  }, []);
  return null;
}
