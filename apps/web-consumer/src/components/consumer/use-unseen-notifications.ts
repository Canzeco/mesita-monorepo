"use client";

// THE BADGE IS LIVE (MESITA-5794; Pato, Genesis L1 point 15: "the count of
// new items updates live, and the items themselves load when the guest
// reloads"). Every consumer_notifications row, whoever writes it, tells the
// guest's Realtime channel `{ kind: "notification", id }` (one trigger on the
// table, migration 20270126092500_realtime_notification_badge.sql). The event
// says only that a row exists: the badge re-reads consumer-notifications-list
// into a read of its own (NOTIFICATION_BADGE_KEY) and counts what it has not
// shown yet. The list on Me › Notifications keeps the list's read
// (NOTIFICATIONS_KEY), which an event never touches, so an open list does not
// change under the guest; it reads again when it is opened after an event
// (useNotificationsFreshOnOpen) and on reload.
//
// With the channel joined the two-minute read is not the freshness source:
// events are, and a reconnect (`resync`) re-reads once. With the `realtime`
// flag off, signed out or the socket away nothing is heard, the badge's own
// read is never made, and the list's read every two minutes is the badge, as
// before.

import { useLayoutEffect, useSyncExternalStore } from "react";
import { NOTIFICATIONS_KEY } from "@/lib/api/reservations";
import { fetchConsumerNotifications } from "@/lib/api/notifications";
import { hasUnseen, useNotificationsSeenAt } from "@/lib/notifications-seen";
import { useLiveConnected, useLiveEvent } from "@/lib/realtime/use-live-event";
import { invalidateCached, readCachedEntry, screenCacheEpoch } from "@/lib/screen-cache";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useCachedQuery } from "@/lib/use-cached-query";
import { NOTIFICATION_KINDS } from "./notification-row";

/** The realtime kind a new notification arrives as. */
export const NOTIFICATION_EVENT = "notification";

/** The badge's own read, filled only once an event was heard. */
export const NOTIFICATION_BADGE_KEY = "notification-badge";

/** Without a live channel: the read is kept this long (as before). */
const POLL_TTL_MS = 2 * 60 * 1000;
/** With a live channel: events re-read; this is only a safety net. */
const LIVE_TTL_MS = 30 * 60 * 1000;
/** Events this close together are one re-read (a credit and its bonus). */
const FOLD_MS = 300;

// ── What was heard, in this tab ─────────────────────────────────────────────

/** When the last event (or resync) was heard, 0 for never. */
let heardAt = 0;
/** The account it was heard for (MESITA-5891): the screen cache's epoch,
 *  which an account change (sign-out, another guest) moves. Module memory
 *  survives a sign-out, so a stamp from an older epoch reads as never. */
let heardEpoch = 0;
/** heardAt for the account signed in now. */
function heardSince(): number {
  return heardEpoch === screenCacheEpoch() ? heardAt : 0;
}
let foldTimer: ReturnType<typeof setTimeout> | null = null;
const heardListeners = new Set<() => void>();

function subscribeHeard(onChange: () => void): () => void {
  heardListeners.add(onChange);
  return () => heardListeners.delete(onChange);
}

/** A notification was written (or the channel was away): the badge reads
 *  again a moment later, once for a burst. */
function onNotificationHeard(): void {
  heardAt = Date.now();
  heardEpoch = screenCacheEpoch();
  for (const l of heardListeners) l();
  if (foldTimer) return;
  foldTimer = setTimeout(() => {
    foldTimer = null;
    invalidateCached(NOTIFICATION_BADGE_KEY);
  }, FOLD_MS);
}

// ── The count ───────────────────────────────────────────────────────────────

type Row = { id: string; kind: string; created_at: string };

/** The newest notification the list can draw, or null. */
export function newestNotificationAt(
  rows: ReadonlyArray<{ kind: string; created_at: string }> | null,
): string | null {
  let newest: string | null = null;
  for (const n of rows ?? []) {
    if (!NOTIFICATION_KINDS.has(n.kind)) continue;
    if (!newest || n.created_at > newest) newest = n.created_at;
  }
  return newest;
}

/** Rows the list can draw that are newer than `seenAt`, each counted once
 *  across the reads given (the list's and the badge's). */
export function unseenNotificationCount(
  reads: ReadonlyArray<ReadonlyArray<Row> | null>,
  seenAt: string | null,
): number {
  const counted = new Set<string>();
  for (const rows of reads) {
    for (const row of rows ?? []) {
      if (counted.has(row.id) || !NOTIFICATION_KINDS.has(row.kind)) continue;
      if (hasUnseen(row.created_at, seenAt)) counted.add(row.id);
    }
  }
  return counted.size;
}

/** Is there a notification this device has not shown yet (MESITA-3717)? A
 *  failed read shows no dot. */
export function useUnseenNotifications(): boolean {
  return useUnseenNotificationCount() > 0;
}

/** How many notifications this device has not shown yet: Me's Notifications
 *  box prints it as a red count (MESITA-3885), the bar's Me tab a dot. The
 *  list's read, plus the badge's own read once an event was heard; a failed
 *  or pending read counts 0, so nothing is drawn. */
export function useUnseenNotificationCount(): number {
  const getSupabase = useLazyBrowserSupabase();
  const live = useLiveConnected();
  const ttl = live ? LIVE_TTL_MS : POLL_TTL_MS;
  const read = () => fetchConsumerNotifications(getSupabase());

  useLiveEvent(NOTIFICATION_EVENT, onNotificationHeard);
  const heard = useSyncExternalStore(subscribeHeard, () => heardSince() > 0, () => false);

  const list = useCachedQuery(NOTIFICATIONS_KEY, read, { ttl });
  const badge = useCachedQuery(heard ? NOTIFICATION_BADGE_KEY : null, read, { ttl });
  const seenAt = useNotificationsSeenAt();
  return unseenNotificationCount([list.data, badge.data], seenAt);
}

/** Me › Notifications, on open: a notification heard since the list's kept
 *  read means that read is old, so it is dropped before the first paint and
 *  the list loads afresh. Once open, the list never reads again on an event. */
export function useNotificationsFreshOnOpen(): void {
  // useLayoutEffect: before the kept rows paint. Mount only, on purpose.
  useLayoutEffect(() => {
    const kept = readCachedEntry(NOTIFICATIONS_KEY);
    if (kept && heardSince() > kept.at) invalidateCached(NOTIFICATIONS_KEY);
  }, []);
}
