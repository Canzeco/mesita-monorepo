// THE GUEST HEARS HOW THEIR BID ENDED (MESITA-6767, Bids 3). A guest sends a
// bid and puts the phone down; each ending is one Me › Notifications row and
// one push, switch bid_guest (../notifications/policy.ts):
//
//   accepted  the won bid's credit_arrived row (./credit-push.ts): "{Place} ·
//             Accepted your bid. MX$1,000 in credits now, MX$500 bonus in
//             1 hour.", the wait read from the row's bonus_wait_minutes.
//   failed    a bid_ended row, outcome failed: "{Place} · Your card was
//             declined, so your bid is closed. Nothing was charged."
//   expired   a bid_ended row, outcome expired: "Mesita · No place accepted
//             your bid. Nothing was charged."
//
// This file is the bid_ended half. SQL writes the row, once per bid
// (wallet_bid_ended_notice, by trigger on wallet_bids, whoever ended the
// bid). The push goes out:
//   · at once, from business-bid-accept, when its own close failed the bid
//     (sendBidEndedPush);
//   · otherwise from the minute cron cron-bid-pushes (runBidGuestPushes), for
//     the rows of the last 10 minutes still unsent
//     (wallet_bid_guest_pushes_due): an expiry, a failure the settle cron
//     closed;
//   · and from the catch-up when a device registers (bidEndedCatchUp).
// Every path goes through the one sender (../notifications/push.ts sendPush):
// the switch, the claim on the row (consumer_push_event_claim, so a row goes
// out once whoever offers it), three tries at most.
//
// The push's data is { kind: "bid_ended", bid_id }: never an amount. On the
// phone, tappedPushPath opens the bid's ticket (/me/bid?id=<bid>).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { pushAllowed } from "../notifications/policy.ts";
import { type CatchUpSource, expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import { type PushLocale, pushText } from "../notifications/push-text.ts";

export const BID_ENDED_KIND = "bid_ended";

/** At most this many pushes a tick; the rest wait for the next. */
export const GUEST_DUE_PER_TICK = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Obj = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export type BidEndedOutcome = "failed" | "expired";

/** The push in one language: the place's name over the sentence for a
 *  declined card ("Mesita" without one, and always for an expiry). Pure. */
export function bidEndedMessage(outcome: BidEndedOutcome, bidId: string, placeName: string | null, locale: PushLocale = "en"): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const title = outcome === "failed" && name && name !== "(unnamed)" ? name : "Mesita";
  return {
    title,
    body: pushText(locale, outcome === "failed" ? "bid.failed" : "bid.expired"),
    data: { kind: BID_ENDED_KIND, bid_id: bidId },
  };
}

/** One bid_ended row as a push. Null when the row does not name its bid,
 *  its guest or an outcome it knows. Pure. */
export function bidEndedPushEvent(row: { notificationId: string; consumerId: string; payload: Obj }): PushEvent | null {
  const bidId = text(row.payload.bid_id) || text(row.payload.key);
  const outcome = text(row.payload.outcome);
  if (!UUID.test(row.notificationId) || !UUID.test(row.consumerId) || !UUID.test(bidId)) return null;
  if (outcome !== "failed" && outcome !== "expired") return null;
  const placeName = text(row.payload.place_name) || null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: "bid_guest",
    subjectId: bidId,
    message: (locale) => bidEndedMessage(outcome, bidId, placeName, locale),
  };
}

/** business-bid-accept failed the bid (the card declined): push its row now.
 *  Never throws; a row not written yet is left to the cron. */
export async function sendBidEndedPush(admin: SupabaseClient, bidId: string, post: Post = expoPost): Promise<void> {
  try {
    if (!UUID.test(bidId)) return;
    const { data, error } = await admin.from("consumer_notifications")
      .select("id, consumer_id, payload").eq("kind", BID_ENDED_KIND).eq("payload->>key", bidId).maybeSingle();
    if (error || !data) return;
    const row = data as { id?: unknown; consumer_id?: unknown; payload?: unknown };
    const event = bidEndedPushEvent({
      notificationId: text(row.id),
      consumerId: text(row.consumer_id),
      payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Obj,
    });
    if (event) await sendPush(admin, event, post);
  } catch {
    console.error("[bid-guest-push] bid_ended not sent");
  }
}

export type GuestPushReport = { due: number; offered: number; errors: string[] };

/** One tick's guest part of cron-bid-pushes: with the `bids` flag and the
 *  bid_guest switch on, every bid_ended row of the last 10 minutes still
 *  owed, of this livemode, offered once more through the one sender. A read
 *  failure is an error (the EF answers 500); a push that did not go out is
 *  not (its claim decides the next tick). Never throws. */
export async function runBidGuestPushes(
  admin: SupabaseClient,
  opts: { livemode: boolean; post?: Post },
): Promise<GuestPushReport> {
  const report: GuestPushReport = { due: 0, offered: 0, errors: [] };
  try {
    if (!(await flagOn(admin, "bids"))) return report;
    if (!(await pushAllowed(admin, "bid_guest"))) return report;
    const { data, error } = await admin.rpc("wallet_bid_guest_pushes_due", { p_livemode: opts.livemode, p_limit: GUEST_DUE_PER_TICK });
    if (error) {
      report.errors.push(`wallet_bid_guest_pushes_due: ${error.message}`);
      return report;
    }
    const rows = (Array.isArray(data) ? data : []) as { notification_id?: unknown; consumer_id?: unknown; payload?: unknown }[];
    report.due = rows.length;
    for (const row of rows) {
      const event = bidEndedPushEvent({
        notificationId: text(row.notification_id),
        consumerId: text(row.consumer_id),
        payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Obj,
      });
      if (!event) continue;
      await sendPush(admin, event, opts.post ?? expoPost);
      report.offered += 1;
    }
  } catch (err) {
    report.errors.push(`bid guest pushes: ${err instanceof Error ? err.message : String(err)}`);
  }
  return report;
}

/** The catch-up (a device registering): the guest's recent bid endings. */
export const bidEndedCatchUp: CatchUpSource = {
  kind: BID_ENDED_KIND,
  pick(_admin, consumerId, rows, _now, allowed, max) {
    if (!allowed("bid_guest")) return Promise.resolve([]);
    const owed: PushEvent[] = [];
    for (const row of rows) {
      if (owed.length >= max) break;
      const event = bidEndedPushEvent({ notificationId: row.id, consumerId, payload: row.payload });
      if (event) owed.push(event);
    }
    return Promise.resolve(owed);
  },
};
