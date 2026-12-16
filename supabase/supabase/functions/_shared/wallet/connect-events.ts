// The Stripe Connect receiver's rules (MESITA-3305, W2b). The Edge Function
// webhook-stripe-event is the thin door: it caps the body, checks
// the secret and the signature, parses, and hands the event here. This
// module decides what an event means and answers by failure class, so the
// fixtures in connect-events.test.ts run it with a fake database and a
// fake Stripe.
//
//   the signature     HMAC-SHA256 over `${t}.${raw}` with the endpoint
//                     secret, constant-time compare, 300-second tolerance
//   the replay guard  stripe_connect_events: inserted first with
//                     processed_at null, set when the work committed; a
//                     duplicate id whose work finished is a replay (200,
//                     ignored); on a 5xx the row is deleted, so Stripe's
//                     retry runs the work. A duplicate whose row is still
//                     unprocessed and older than EVENT_STALE_MS is no replay,
//                     whatever its type (MESITA-5644, MESITA-5874): the
//                     delivery before it died part-way, so the retry takes
//                     the row and runs the work again, finishing the half
//                     that is missing (every RPC is replay-safe). A fresh
//                     unprocessed row is a delivery working now: 409, so
//                     Stripe comes back (duplicateVerdict)
//   the answers       200 {ok, ignored: unknown_account | livemode | replay |
//                     unhandled}; 409 replay_in_progress; 500 settle_failed {code, event_id, account,
//                     error} when an RPC or the database failed, so Stripe
//                     retries; a known account with a completed session that
//                     names no row of ours is a 500 too
//   disputes          only a lost charge.dispute.closed moves money: the
//                     charge's current amount_refunded is read from Stripe
//                     on the place's account and amount_refunded + the
//                     disputed amount goes to the same refund RPCs with
//                     p_reason dispute_lost (MESITA-3460); created, won and
//                     warning_closed move none
//   a dispute's hold  (MESITA-5578) on a voucher purchase, created holds the
//                     guest's credit at the place up to the purchase's face
//                     value (wallet_dispute_hold_open); closed and not lost
//                     releases it, lost ends it after the refund RPC's
//                     reversal (wallet_dispute_hold_close). A balance hold,
//                     one row per dispute id, never lot tracking; both RPCs
//                     are replay-safe and a failure answers 500. The held
//                     amount is worked out by wallet_balance at read time
//                     (MESITA-5644), so the reversal itself lowers it: a
//                     lost dispute freezes nothing between its two RPCs
//   every log line    carries event.id and event.account
//   a basket          (MESITA-3841) several purchase rows on one PaymentIntent:
//                     payment_intent.* credits or releases every row; what a
//                     refund or a lost dispute took is spread over the rows
//                     in order (spreadGone), each row's cumulative share to
//                     the refund RPC; a single row reads exactly as before
//   Mesita's fee      (MESITA-5609) after a refund or a lost dispute on a
//                     voucher charge that carried it, what Stripe returned
//                     of the fee is read from Stripe and written on the rows
//                     (fee.ts recordFeeReturned). A refund the place made on
//                     its own Stripe account and a lost dispute return none,
//                     so none is recorded; a charge with no fee reads nothing.
//                     On a lost dispute the fee is read last, after the hold
//                     ended (MESITA-5839). A fee returned by hand in Stripe's
//                     dashboard is Mesita's own webhook's to record
//                     (premier/platform-fee-events.ts, application_fee.refunded)
//   another account   (MESITA-7108) of the place, in
//                     place_payment_accounts_other: refunds, disputes and late
//                     payments settle as on the current account; its
//                     account.updated makes a pending account that can charge
//                     the current one, and does nothing for an archived one
//   a partner         (MESITA-5722) an account in partners, not in
//                     place_payment_accounts: account.updated re-reads it
//                     from Stripe and sets payouts_ready (partnerEvent);
//                     every other type is ignored partner_account

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { applyPartnerAccountUpdate, partnerByAccount, type PartnerRow } from "../partners/connect.ts";
import { CONNECT_EVENT_TYPES, type ConnectEvent, type EventAnswer, type EventDeps, failed, ignored } from "./connect-event-shape.ts";
import { duplicateVerdict, inProgress } from "./connect-event-replay.ts";
import { dispatch } from "./connect-event-dispatch.ts";
import { checkPendingAccount, type OtherAccountRow, readOtherAccount } from "../business/payments-other-accounts.ts";
import { registerAndStamp } from "../business/pm-domains.ts";

/** The whole decision for one verified event. */
export async function handleConnectEvent(deps: EventDeps, event: ConnectEvent): Promise<EventAnswer> {
  const tag = JSON.stringify({ event_id: event.id, account: event.account ?? null, type: event.type });
  if (typeof event.livemode === "boolean" && event.livemode !== deps.livemode) {
    console.log("[connect-events] livemode", tag);
    return ignored("livemode");
  }
  if (!(CONNECT_EVENT_TYPES as readonly string[]).includes(event.type)) {
    console.log("[connect-events] unhandled", tag);
    return ignored("unhandled");
  }
  if (!event.account) {
    console.log("[connect-events] no_account", tag);
    return ignored("unknown_account");
  }

  // The account must be one of ours.
  const { data: acct, error: acctErr } = await deps.admin
    .from("place_payment_accounts")
    .select("place_id, stripe_account_id, livemode, last_event_created")
    .eq("stripe_account_id", event.account)
    .maybeSingle();
  if (acctErr) {
    console.error("[connect-events] account_read", tag, acctErr.message);
    return failed(event, "account_read", acctErr.message);
  }
  // MESITA-7108: or one of the place's other accounts. A pending one's
  // account.updated may make it the current one; an archived one's changes
  // nothing. Every other event settles as the current account's would.
  let place = acct as { place_id: string; last_event_created: number | null } | null;
  if (!place) {
    let other: OtherAccountRow | null;
    try {
      other = await readOtherAccount(deps.admin, event.account);
      if (other && event.type === "account.updated") return await otherAccountUpdated(deps, other, tag);
    } catch (err) {
      console.error("[connect-events] other_account", tag, errorMessage(err));
      return failed(event, "other_account", errorMessage(err));
    }
    if (!other) return await partnerEvent(deps, event, tag);
    place = { place_id: other.place_id, last_event_created: null };
  }

  // The replay guard: inserted before the work, deleted on a failure. A
  // duplicate of a row left unprocessed (dead or failed) is taken and run
  // again, whatever its type (duplicateVerdict).
  const nowMs = deps.nowMs ?? Date.now();
  const { error: insErr } = await deps.admin.from("stripe_connect_events").insert({
    id: event.id,
    account: event.account,
    type: event.type,
    created: event.created ?? Math.floor(nowMs / 1000),
  });
  if (insErr) {
    if (insErr.code !== "23505") {
      console.error("[connect-events] event_insert", tag, insErr.message);
      return failed(event, "event_insert", insErr.message);
    }
    // MESITA-5644, MESITA-5874: a delivery that died part-way left its row
    // unprocessed. Stripe's retry is then no replay: it runs the work again.
    const verdict = await duplicateVerdict(deps.admin, "stripe_connect_events", event.id, nowMs);
    if (verdict === "unreadable") {
      console.error("[connect-events] event_read", tag);
      return failed(event, "event_read", "the event's row could not be read");
    }
    if (verdict === "replay") {
      console.log("[connect-events] replay", tag);
      return ignored("replay");
    }
    if (verdict === "in_progress") {
      console.log("[connect-events] replay_in_progress", tag);
      return inProgress(event.id);
    }
    console.log("[connect-events] replay_unfinished", tag);
  }

  let answer: EventAnswer;
  try {
    answer = await dispatch(deps, event, place, tag);
  } catch (err) {
    const message = errorMessage(err);
    console.error("[connect-events] settle_failed", tag, message);
    await forget(deps.admin, event.id);
    return failed(event, "settle_failed", message);
  }
  if (answer.status >= 500) {
    await forget(deps.admin, event.id);
    return answer;
  }
  const { error: doneErr } = await deps.admin.from("stripe_connect_events").update({ processed_at: new Date().toISOString() }).eq("id", event.id);
  if (doneErr) console.error("[connect-events] processed_at", tag, doneErr.message);
  console.log("[connect-events] done", tag, JSON.stringify(answer.body));
  return answer;
}

/** account.updated on a place's other account (MESITA-7108). It needs no replay
 *  guard: the work is a fresh read of Stripe, and the swap happens once. */
async function otherAccountUpdated(deps: EventDeps, other: OtherAccountRow, tag: string): Promise<EventAnswer> {
  if (other.status !== "pending") {
    console.log("[connect-events] archived_account", tag);
    return ignored("archived_account");
  }
  const { promoted } = await checkPendingAccount(deps.admin, deps.stripe, other, deps.livemode);
  console.log("[connect-events] pending_account", tag, JSON.stringify({ place_id: other.place_id, promoted }));
  if (promoted) {
    // As account.updated does for the current account: never blocking.
    await registerAndStamp(deps.admin, deps.stripe, { placeId: other.place_id, accountId: other.stripe_account_id, livemode: deps.livemode })
      .catch((err) => console.error("[connect-events] express_domains_failed", JSON.stringify({ place_id: other.place_id, error: String(err).slice(0, 200) })));
  }
  return { status: 200, body: { ok: true, place_id: other.place_id, outcome: promoted ? "account_promoted" : "account_pending" } };
}

/** An event for an account that is no place's (MESITA-5722): a partner's
 *  account (partners.stripe_account_id) takes account.updated only, which
 *  re-reads the account from Stripe and sets payouts_ready
 *  (partners/connect.ts). It needs no replay guard: the work is a fresh read
 *  of Stripe's state, so a repeat or a late delivery writes the truth again.
 *  Any other event for a partner's account is acknowledged and ignored; an
 *  account that is neither is unknown_account, as before. */
async function partnerEvent(deps: EventDeps, event: ConnectEvent, tag: string): Promise<EventAnswer> {
  let partner: PartnerRow | null;
  try {
    partner = await partnerByAccount(deps.admin, event.account as string);
  } catch (err) {
    console.error("[connect-events] partner_read", tag, errorMessage(err));
    return failed(event, "partner_read", errorMessage(err));
  }
  if (!partner) {
    console.log("[connect-events] unknown_account", tag);
    return ignored("unknown_account");
  }
  if (event.type !== "account.updated") {
    console.log("[connect-events] partner_unhandled", tag);
    return ignored("partner_account");
  }
  try {
    const { payouts_ready } = await applyPartnerAccountUpdate(deps.admin, deps.stripe, partner);
    console.log("[connect-events] partner_account_updated", tag, JSON.stringify({ partner_id: partner.id, payouts_ready }));
    return { status: 200, body: { ok: true, partner_id: partner.id, outcome: "partner_account_updated", payouts_ready } };
  } catch (err) {
    console.error("[connect-events] partner_update_failed", tag, errorMessage(err));
    return failed(event, "partner_update_failed", errorMessage(err));
  }
}

async function forget(admin: SupabaseClient, eventId: string): Promise<void> {
  const { error } = await admin.from("stripe_connect_events").delete().eq("id", eventId);
  if (error) console.error("[connect-events] event_delete", eventId, error.message);
}
