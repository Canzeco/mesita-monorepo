"use client";

// THE BALANCE IS LIVE (MESITA-5803; Pato, Genesis L1 point 15): the database
// tells the guest's channel when their money at a place changed (a
// wallet_entries row: a voucher credited, a gift sent or received, a refund,
// a pay) or when Pending credit turned Available, as `{ kind: "balance", id:
// <place id> }`; and when a voucher purchase changed status, as `{ kind:
// "purchase", id: <purchase id> }` (migration
// 20270126092400_realtime_guest_balance.sql). No amount travels: a screen
// that shows a balance hears the event and re-reads through its Edge
// Function, and the server's answer is what it draws.
//
// One write can send a few events at once (a voucher and its bonus are two
// entries, plus the purchase's own status): they are folded into one re-read
// a moment later. With the flag off, signed out or outside the provider the
// handler never runs and the screen reads as it did before.

import { useEffect, useRef } from "react";
import { useLiveEvent } from "./use-live-event";

/** The guest's money at one place changed; `id` is the place. */
export const BALANCE_EVENT = "balance";
/** A voucher purchase changed status; `id` is the purchase. */
export const PURCHASE_EVENT = "purchase";

/** Events this close together are one re-read. */
export const BALANCE_FOLD_MS = 300;

/**
 * Call `reread` once after the guest's balance changed: at `placeId` only when
 * one is given, at a place `shows` answers true for when that is given (a
 * list: only the places it holds, MESITA-5891), anywhere otherwise.
 * `purchases` also re-reads when any of the guest's voucher purchases changed
 * status (a screen that shows "confirming"). After a reconnect (`resync`) it
 * re-reads once whatever the place.
 */
export function useBalanceLive(
  reread: () => void,
  {
    placeId = null,
    shows = null,
    purchases = false,
  }: {
    placeId?: string | null;
    shows?: ((placeId: string) => boolean) | null;
    purchases?: boolean;
  } = {},
): void {
  const latest = useRef(reread);
  useEffect(() => {
    latest.current = reread;
  }, [reread]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  const schedule = () => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      latest.current();
    }, BALANCE_FOLD_MS);
  };

  const place = placeId ? placeId.toLowerCase() : null;
  useLiveEvent(BALANCE_EVENT, (event) => {
    if (event.resync) return schedule();
    if (place) {
      if (event.id === place) schedule();
      return;
    }
    if (shows) {
      if (event.id && shows(event.id)) schedule();
      return;
    }
    schedule();
  });
  useLiveEvent(PURCHASE_EVENT, (event) => {
    if (purchases && !event.resync) schedule();
  });
}
