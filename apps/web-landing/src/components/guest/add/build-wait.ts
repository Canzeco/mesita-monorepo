// THE PLACES BEING ADDED (MESITA-8142, Pato: "a beautiful waiting animation …
// maybe that modal closable"): one small store, so the wait outlives the window
// that started it. Two doors start one: back from Stripe (the payment row) and
// the free test (the Google place id). PlaceWait, mounted once in the shell,
// asks the server and draws the window or the bar.
//
// Kept in sessionStorage, so a reload keeps the wait: ids, the name and times
// only. Google's photo is read once and never stored; it lives in memory.

import { useSyncExternalStore } from "react";

import type { addPayment, freeTestAdd } from "@/lib/api/add-place";
import { placeHref } from "@/lib/place-route";

/** checking: the free add's call broke, so the place may not exist yet.
 *  slow: still adding, past the time the window promises. */
type WaitState = "checking" | "adding" | "slow" | "ready" | "failed";

export type Wait = {
  key: string;
  source: "paid" | "free";
  /** paid: the payment row. free: the Google place id. */
  id: string;
  name: string;
  /** For the photo; null when it is not known. */
  googlePlaceId: string | null;
  startedAt: number;
  state: WaitState;
  /** The place's page, once it is ready. */
  href: string | null;
};

type Snapshot = {
  waits: Wait[];
  /** The wait whose window is open. */
  openKey: string | null;
  /** By Google place id; null is a place with no photo. */
  photos: Record<string, string | null>;
  /** Places added in this tab: Google place id to the place's page. It outlives
   *  the wait, so a list read before the add says "On Mesita" (MESITA-8149). */
  added: Record<string, string>;
};

/** A create takes about 2:25, the slowest seen 3:50 (2026-12-29). */
export const SLOW_MS = 5 * 60_000;
/** After this the wait is let go: the server finishes on its own. */
export const END_MS = 30 * 60_000;

const STORE = "mesita.add.waits";
const CHECKOUT = "mesita.add.checkout";
const EMPTY: Snapshot = { waits: [], openKey: null, photos: {}, added: {} };

let now: Snapshot = EMPTY;
let restored = false;
const listeners = new Set<() => void>();

function set(next: Partial<Snapshot>) {
  now = { ...now, ...next };
  try {
    window.sessionStorage.setItem(
      STORE,
      JSON.stringify({ waits: now.waits, openKey: now.openKey }),
    );
  } catch {
    // Storage is blocked: the wait lives until a reload.
  }
  listeners.forEach((tell) => tell());
}

const isWait = (v: unknown): v is Wait => {
  const w = v as Wait | null;
  return (
    !!w &&
    typeof w.key === "string" &&
    typeof w.id === "string" &&
    typeof w.name === "string" &&
    typeof w.startedAt === "number" &&
    typeof w.state === "string"
  );
};

/** The waits a reload left. Once, in the browser. */
export function restoreWaits(): void {
  if (restored) return;
  restored = true;
  try {
    const kept = JSON.parse(
      window.sessionStorage.getItem(STORE) ?? "null",
    ) as Partial<Snapshot> | null;
    const waits = (Array.isArray(kept?.waits) ? kept.waits : [])
      .filter(isWait)
      .filter((w) => Date.now() - w.startedAt < END_MS)
      .filter((w) => !now.waits.some((mine) => mine.key === w.key));
    if (waits.length === 0) return;
    set({
      waits: [...now.waits, ...waits],
      openKey:
        now.openKey ??
        (waits.some((w) => w.key === kept?.openKey)
          ? (kept?.openKey ?? null)
          : null),
    });
  } catch {
    // Unreadable: nothing to bring back.
  }
}

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};

export const useWaits = (): Snapshot =>
  useSyncExternalStore(
    subscribe,
    () => now,
    () => EMPTY,
  );

const addedWith = (wait: Wait): Snapshot["added"] =>
  wait.googlePlaceId && wait.state === "ready" && wait.href
    ? { ...now.added, [wait.googlePlaceId]: wait.href }
    : now.added;

/** A place found to be on Mesita with no wait. */
export function keepAdded(googlePlaceId: string, href: string): void {
  set({ added: { ...now.added, [googlePlaceId]: href } });
}

/** Start waiting for a place, or show the wait it already has. */
export function startWait(
  wait: Pick<Wait, "source" | "id" | "name" | "googlePlaceId"> &
    Partial<Pick<Wait, "state" | "href">>,
  open: boolean,
): void {
  const key = `${wait.source}:${wait.id}`;
  const fresh: Wait = {
    state: "adding",
    href: null,
    ...wait,
    key,
    startedAt: Date.now(),
  };
  const held = now.waits.find((w) => w.key === key);
  set({
    waits:
      held && held.state !== "failed"
        ? now.waits
        : [fresh, ...now.waits.filter((w) => w.key !== key)],
    openKey: open ? key : now.openKey,
    added: addedWith(fresh),
  });
}

export const waitOf = (key: string): Wait | undefined =>
  now.waits.find((w) => w.key === key);

export function patchWait(
  key: string,
  patch: Partial<Pick<Wait, "state" | "href" | "name">>,
): void {
  const held = waitOf(key);
  if (!held) return;
  const next = { ...held, ...patch };
  // The same answer again: nothing to draw.
  if (
    next.state === held.state &&
    next.href === held.href &&
    next.name === held.name
  )
    return;
  set({
    waits: now.waits.map((w) => (w.key === key ? next : w)),
    added: addedWith(next),
  });
}

export function dropWait(key: string): void {
  set({
    waits: now.waits.filter((w) => w.key !== key),
    openKey: now.openKey === key ? null : now.openKey,
  });
}

export const openWait = (key: string): void => set({ openKey: key });

/** Close the window: the wait goes on in the bar. A failure was read, so it
 *  goes away. */
export function closeWait(): void {
  const { openKey } = now;
  if (openKey && waitOf(openKey)?.state === "failed") dropWait(openKey);
  else set({ openKey: null });
}

export function keepPhoto(googlePlaceId: string, url: string | null): void {
  set({ photos: { ...now.photos, [googlePlaceId]: url } });
}

/** The place this tab went to pay for, so its window can show it on the way
 *  back: Stripe returns only the payment row. */
export function rememberCheckout(place: {
  googlePlaceId: string;
  name: string;
}): void {
  try {
    window.sessionStorage.setItem(CHECKOUT, JSON.stringify(place));
  } catch {
    // Storage is blocked: the window has no photo, and the server says the name.
  }
}

export function takeCheckout(): {
  googlePlaceId: string;
  name: string;
} | null {
  try {
    const kept = JSON.parse(
      window.sessionStorage.getItem(CHECKOUT) ?? "null",
    ) as { googlePlaceId?: unknown; name?: unknown } | null;
    window.sessionStorage.removeItem(CHECKOUT);
    return typeof kept?.googlePlaceId === "string" &&
      typeof kept.name === "string"
      ? { googlePlaceId: kept.googlePlaceId, name: kept.name }
      : null;
  } catch {
    return null;
  }
}

/** What a payment's answer makes of its wait. Money that came back, or never
 *  arrived, is never told as a place that was added. */
export function paidAnswer(
  pay: Awaited<ReturnType<typeof addPayment>>,
): Partial<Pick<Wait, "state" | "href" | "name">> {
  const name = pay.name ? { name: pay.name } : {};
  switch (pay.status) {
    case "refunded":
    case "refund_pending":
    case "expired":
    case "disputed":
      return { ...name, state: "failed" };
    case "created":
      if (pay.place && !pay.place.building)
        return {
          ...name,
          state: "ready",
          href: placeHref(pay.place.slug || pay.place.id),
        };
  }
  return { ...name, state: "adding" };
}

/** What a look for a free add makes of its wait; null: not there (yet). */
export function freeAnswer(
  answer: Awaited<ReturnType<typeof freeTestAdd>>,
): Partial<Pick<Wait, "state" | "href">> | null {
  if (answer.kind !== "place") return null;
  return answer.building
    ? { state: "adding" }
    : { state: "ready", href: placeHref(answer.slug || answer.id) };
}
