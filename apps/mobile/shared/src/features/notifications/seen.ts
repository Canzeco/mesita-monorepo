import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";

import { useCapabilities, useMyProfile } from "@/features/auth";
import { features } from "@/lib/app-features";
import { LIVE, useLiveEvent } from "@/lib/realtime";
import { plain } from "@/lib/storage";

import { listNotices, type Notice } from "./api";

// THE BAR'S RED BUBBLE COUNTS WHAT THIS DEVICE HAS NOT SHOWN (the deleted web
// guest app's use-unseen-notifications.ts and lib/notifications-seen.ts): a notice newer
// than the newest one Notifications last showed. Opening Notifications clears
// it. Nothing shown yet: every notice counts. The mark is the guest's, kept
// under their id (MESITA-5992): the next account on this phone starts its own.

const KEY = "mesita.notifications-seen-at";

/** Whose news a notice is: Me's Reservations and Tickets cells wear their own
 *  count (MESITA-7256), which opening that page clears; opening Notifications
 *  clears every one. */
type NewsArea = "reservations" | "tickets";
const AREA: Record<string, NewsArea> = {
  reservation: "reservations",
  booking: "reservations",
  credit_ready: "tickets",
  credit_arrived: "tickets",
  ticket_ended: "tickets",
  bill_paid: "tickets",
  bid_ended: "tickets",
  credit_locked: "tickets",
  refund_funded: "tickets",
  refund_not_recovered: "tickets",
  refund_paid: "tickets",
  refund_returned: "tickets",
};

/** THE NOTICES OF A PRODUCT THAT IS OFF (MESITA-7724): what already happened
 *  to a table, a bill or a credit is still told. Only a notice that invites
 *  something new ("bids are open") is not listed and not counted; it is kept,
 *  and returns with the switch. */
const PAYMENTS_INVITES = new Set(["bids_open"]);
/** What Mesita Wallet never lists (MESITA-8063): bids, a won bid's credit, and
 *  what belongs to a place's team or its guarantor. That the guest's own bank
 *  account changed is listed: whoever did not do it must be able to say so. */
const NOT_IN_WALLET = new Set(["bids_open", "bid_ended", "commerce_ended", "guarantor_debt", "place_reported"]);
const inWallet = (row: Notice): boolean => !NOT_IN_WALLET.has(row.kind) && typeof row.payload?.bid_id !== "string";
export function useShownNotices(): (rows: readonly Notice[]) => Notice[] {
  const { payments } = useCapabilities();
  return useCallback((rows) => rows.filter((row) => (payments || !PAYMENTS_INVITES.has(row.kind)) && (features.discovery || inWallet(row))), [payments]);
}

const keyOf = (guestId: string, area?: NewsArea) => (area ? `${KEY}.${area}:${guestId}` : `${KEY}:${guestId}`);
const seenKey = (guestId: string | null, area?: NewsArea) => ["notices-seen-at", guestId, area ?? "all"] as const;

/** The signed-in guest's id; none before their profile is read. */
function useGuestId(): string | null {
  return useMyProfile().data?.id ?? null;
}

/** Is `at` later than what was seen? Nothing seen yet: yes. */
function isUnseen(at: string, seenAt: string | null): boolean {
  const n = Date.parse(at);
  if (!Number.isFinite(n)) return false;
  const s = seenAt ? Date.parse(seenAt) : Number.NaN;
  return !Number.isFinite(s) || n > s;
}

// THE BUBBLE IS LIVE (MESITA-5814, the web's MESITA-5794): every
// consumer_notifications row tells the guest's Realtime channel `{ kind:
// "notification", id }`. The event only says a row exists: the notices are
// read again (once for a burst, however many readers hear it) and counted
// as before. With the flag off, signed out or the socket away nothing is
// heard and the read stays what it was.

export const noticesKey = ["notices"] as const;
/** Events this close together are one re-read (a booking and its notice). */
const FOLD_MS = 300;
/** The fold running per query client (MESITA-5936): every reader of one
 *  client shares it, so a burst is one re-read; another client (a test, a
 *  signed-out reset) never waits on this one's. */
const folds = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();

/** Re-read the notices once for a burst of events on this client. */
function foldNoticeRead(client: QueryClient): void {
  if (folds.has(client)) return;
  folds.set(
    client,
    setTimeout(() => {
      folds.delete(client);
      void client.invalidateQueries({ queryKey: noticesKey });
    }, FOLD_MS),
  );
}

/** What this device has not shown: every notice, or one area's. */
function useUnseenCount(enabled: boolean, area?: NewsArea): number {
  const client = useQueryClient();
  useLiveEvent(LIVE.notification, () => {
    if (enabled) foldNoticeRead(client);
  });
  const guestId = useGuestId();
  const shown = useShownNotices();
  const notices = useQuery({ queryKey: noticesKey, queryFn: ({ signal }) => listNotices(signal), enabled });
  const seen = useQuery({ queryKey: seenKey(guestId), queryFn: () => plain.get(keyOf(guestId ?? "")), enabled: enabled && guestId !== null });
  const areaSeen = useQuery({ queryKey: seenKey(guestId, area), queryFn: () => plain.get(keyOf(guestId ?? "", area)), enabled: enabled && guestId !== null && area !== undefined });
  if (!enabled || !notices.data || guestId === null || seen.isPending || (area && areaSeen.isPending)) return 0;
  return shown(notices.data).filter((row) => (!area || (AREA[row.kind] === area && isUnseen(row.when, areaSeen.data ?? null))) && isUnseen(row.when, seen.data ?? null)).length;
}

/** The red counts Me's cells show, and their sum, the bar's: ONE NUMBER
 *  (Pato, 2026-12-18, MESITA-7387: "1 + 1 = 1 or 2 buddy?"). A reservation's
 *  notice counts on Reservations and on Notifications, so the bar says 2.
 *  Mesita Wallet's Me has no Tickets cell, so its bar does not add them. */
export function useMeNews(enabled: boolean): { notifications: number; reservations: number; tickets: number; total: number } {
  const notifications = useUnseenCount(enabled);
  const reservations = useUnseenCount(enabled, "reservations");
  const tickets = useUnseenCount(enabled, "tickets");
  return { notifications, reservations, tickets, total: notifications + reservations + (features.discovery ? tickets : 0) };
}

/** Notifications calls this once its list is on screen. */
export function useMarkSeen(rows: readonly Notice[] | undefined, area?: NewsArea): void {
  const client = useQueryClient();
  const guestId = useGuestId();
  const newest = rows?.reduce<string | null>((max, row) => (max === null || row.when > max ? row.when : max), null) ?? null;
  useEffect(() => {
    if (!newest || !guestId) return;
    // Never move the mark backwards.
    const seen = client.getQueryData<string | null>(seenKey(guestId, area));
    if (seen && !isUnseen(newest, seen)) return;
    void plain.set(keyOf(guestId, area), newest).then(() => client.setQueryData(seenKey(guestId, area), newest));
  }, [client, newest, guestId, area]);
}

/** Reservations and Tickets call this: their own news is on screen. */
export function useMarkAreaSeen(area: NewsArea): void {
  const notices = useQuery({ queryKey: noticesKey, queryFn: ({ signal }) => listNotices(signal) });
  useMarkSeen(notices.data?.filter((row) => AREA[row.kind] === area), area);
}
