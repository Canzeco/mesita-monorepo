// WHO WANTS BIDS (MESITA-7224): bids are off at launch, and the phone's Coming
// soon page has "Tell me when it's ready". One row per guest in bid_interest,
// this module its one writer. The get and the save are never behind the
// `bids` flag: they exist for the time the flag is off.
//
// TELLING THEM (MESITA-7598): once bids are open, admin-bid-interest-notify
// runs tellBidInterest. Each guest not yet told gets one Me › Notifications
// row (kind bids_open) and its push, through the one sender. Sent once: SQL
// bid_interest_tell writes the row and stamps told_at in one step, so a
// second run finds nobody; the push is keyed by that row's claim. Built, not
// run: it refuses while the `bids` flag is off.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { json } from "../core/http.ts";
import { expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import { type PushLocale, pushText } from "../notifications/push-text.ts";
import { trimmedText } from "../core/input.ts";
import { isUuid } from "../places/place-id.ts";

const TABLE = "bid_interest";

/** consumer-bid-interest-get's body: whether this guest already asked. */
export async function readBidInterest(admin: SupabaseClient, consumerId: string): Promise<Response> {
  const { data, error } = await admin.from(TABLE).select("consumer_id").eq("consumer_id", consumerId).maybeSingle();
  if (error) throw new Error(`bid_interest read: ${error.message}`);
  return json({ ok: true, saved: data !== null });
}

/** consumer-bid-interest-save's body: a second press keeps the first row. */
export async function saveBidInterest(admin: SupabaseClient, consumerId: string): Promise<Response> {
  const { error } = await admin
    .from(TABLE)
    .upsert({ consumer_id: consumerId }, { onConflict: "consumer_id", ignoreDuplicates: true });
  if (error) throw new Error(`bid_interest save: ${error.message}`);
  return json({ ok: true, saved: true });
}

/** Guests told per run at most; the rest wait for the next run. */
export const TELL_PER_RUN = 500;

/** The push: Mesita over one sentence. Its data names only its kind; on the
 *  phone it opens the app. Pure. */
export function bidsOpenMessage(locale: PushLocale = "en"): PushMessage {
  return { title: "Mesita", body: pushText(locale, "bid.open"), data: { kind: "bids_open" } };
}

/** One told guest's push, keyed by their new row. Null for a row that does
 *  not name both. Pure. */
export function bidsOpenPushEvent(row: { notification_id?: unknown; guest_id?: unknown }): PushEvent | null {
  const notificationId = trimmedText(row.notification_id);
  const consumerId = trimmedText(row.guest_id);
  if (!isUuid(notificationId) || !isUuid(consumerId)) return null;
  return {
    notificationId,
    consumerId,
    eventType: "bids_open",
    subjectId: consumerId,
    message: bidsOpenMessage,
  };
}

export type TellReport = { ok: true; told: number; offered: number; more: boolean } | {
  ok: false;
  code: "bids_off" | "read_failed";
  error: string;
};

/** admin-bid-interest-notify's body. With the `bids` flag on: tell up to
 *  TELL_PER_RUN guests not yet told (rows written and told_at stamped in
 *  SQL), then push each new row. `more` is true when a full batch went out,
 *  so the caller runs it again. A push that did not go out is not an error:
 *  the row is in Me › Notifications either way. */
export async function tellBidInterest(admin: SupabaseClient, post: Post = expoPost): Promise<TellReport> {
  if (!(await flagOn(admin, "bids"))) {
    return { ok: false, code: "bids_off", error: "Bids are off: turn the bids flag on first." };
  }
  const { data, error } = await admin.rpc("bid_interest_tell", { p_limit: TELL_PER_RUN });
  if (error) return { ok: false, code: "read_failed", error: `bid_interest_tell: ${error.message}` };
  const rows = (Array.isArray(data) ? data : []) as { notification_id?: unknown; guest_id?: unknown }[];
  let offered = 0;
  for (const row of rows) {
    const event = bidsOpenPushEvent(row);
    if (!event) continue;
    await sendPush(admin, event, post);
    offered += 1;
  }
  return { ok: true, told: rows.length, offered, more: rows.length >= TELL_PER_RUN };
}
