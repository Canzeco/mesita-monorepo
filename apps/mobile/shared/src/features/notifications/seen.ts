import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useMyProfile } from "@/features/auth";
import { LIVE, useLiveEvent } from "@/lib/realtime";
import { plain } from "@/lib/storage";

import { listNotices, type Notice } from "./api";

// THE BAR'S RED BUBBLE COUNTS WHAT THIS DEVICE HAS NOT SHOWN (the deleted web
// guest app's use-unseen-notifications.ts and lib/notifications-seen.ts): a notice newer
// than the newest one Notifications last showed. Opening Notifications clears
// it. Nothing shown yet: every notice counts. The mark is the guest's, kept
// under their id (MESITA-5992): the next account on this phone starts its own.

const KEY = "mesita.notifications-seen-at";
const keyOf = (guestId: string) => `${KEY}:${guestId}`;
const seenKey = (guestId: string | null) => ["notices-seen-at", guestId] as const;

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

const noticesKey = ["notices"] as const;
/** Events this close together are one re-read (a booking and its notice). */
const FOLD_MS = 300;
/** The fold running per query client (MESITA-5936): every reader of one
 *  client shares it, so a burst is one re-read; another client (a test, a
 *  signed-out reset) never waits on this one's. */
const folds = new WeakMap<QueryClient, ReturnType<typeof setTimeout>>();

/** Re-read the notices once for a burst of events on this client. */
function foldNoticeRead(client: QueryClient, foldMs: number = FOLD_MS): void {
  if (folds.has(client)) return;
  folds.set(
    client,
    setTimeout(() => {
      folds.delete(client);
      void client.invalidateQueries({ queryKey: noticesKey });
    }, foldMs),
  );
}

export function useUnseenCount(enabled: boolean): number {
  const client = useQueryClient();
  useLiveEvent(LIVE.notification, () => {
    if (enabled) foldNoticeRead(client);
  });
  const guestId = useGuestId();
  const notices = useQuery({ queryKey: noticesKey, queryFn: ({ signal }) => listNotices(signal), enabled });
  const seen = useQuery({ queryKey: seenKey(guestId), queryFn: () => plain.get(keyOf(guestId ?? "")), enabled: enabled && guestId !== null });
  if (!enabled || !notices.data || guestId === null || seen.isPending) return 0;
  return notices.data.filter((row) => isUnseen(row.when, seen.data ?? null)).length;
}

/** Notifications calls this once its list is on screen. */
export function useMarkSeen(rows: readonly Notice[] | undefined): void {
  const client = useQueryClient();
  const guestId = useGuestId();
  const newest = rows?.reduce<string | null>((max, row) => (max === null || row.when > max ? row.when : max), null) ?? null;
  useEffect(() => {
    if (!newest || !guestId) return;
    // Never move the mark backwards (the deleted web guest app's notifications-seen.ts).
    const seen = client.getQueryData<string | null>(seenKey(guestId));
    if (seen && !isUnseen(newest, seen)) return;
    void plain.set(keyOf(guestId), newest).then(() => client.setQueryData(seenKey(guestId), newest));
  }, [client, newest, guestId]);
}
