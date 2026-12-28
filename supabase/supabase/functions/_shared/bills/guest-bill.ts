// The guest's side of the waiter-led bill: the answer to a bill
// (consumer-bill-answer) and the QR and poll (consumer-pay-code-get),
// MESITA-5448. The callers checked the body; these throw on a failed read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { callTabRpc, hashTabToken, mintTabToken } from "./tab.ts";
import { readWalletPlaces } from "../wallet/wallet.ts";
import { readPayBillGrace } from "../wallet/money-config.ts";
import { limitHitSince, limitSubjectId } from "../core/limits.ts";
import { type BillRow, billState, liveBillTopic, readBill, readGuestActiveBill, TICKET_MIN } from "./pay-bill.ts";
import { guestBillView } from "./pay-bill-view.ts";
import { hashPayCode, mintPayCode } from "./pay-bill-input.ts";
import { awayBill, endTicket, seeBill, tellGuest } from "./pay-bill-end.ts";
import { billRefusal } from "./pay-bill-refusals.ts";
import { COMMERCE_ENDED_GUEST, commerceEnded } from "../business/commerce-accounts.ts";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { billPaidBy, sendBillPaidPush } from "./bill-paid-push.ts";
import { countBillVisit } from "../rewards/bill-visit.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";

/** The guest's `action` on `billId`; `version` is the one on screen.
 *  `useCredits` false is their credits switch off (MESITA-7096);
 *  `maxCreditCents` the credits on it, never exceeded (MESITA-8096). */
export async function answerBill(
  admin: SupabaseClient,
  user: { id: string },
  input: { billId: string; action: unknown; version: unknown; useCredits?: boolean; maxCreditCents?: number | null },
): Promise<Response> {
  const { billId, action, version } = input;
  const versioned = action === "accept" || action === "decline";
  let r: Record<string, unknown>;
  if (action === "cancel") {
    const bill = await readBill(admin, billId);
    if (!bill || bill.consumer_id !== user.id) r = { ok: false, code: "gone" };
    else {
      const out = await endTicket(admin, bill, "guest", { consumerId: user.id });
      r = out.ok ? { ok: true, outcome: "cancelled" } : { ok: false, code: out.code, tab_id: out.tabId ?? null };
    }
  } else if (action === "accept") {
    // MESITA-7124: a bill sent before the place's Merchant account ended.
    const bill = await readBill(admin, billId);
    if (bill && await commerceEnded(admin, bill.place_id)) return json(COMMERCE_ENDED_GUEST, 409);
    r = await callTabRpc(admin, "pay_bill_accept", {
      p_bill_id: billId,
      p_consumer_id: user.id,
      p_version: version,
      // The accepted bill's own key: nobody scans it, so its plaintext is dropped.
      p_token_hash: await hashTabToken(mintTabToken()),
      p_use_credits: input.useCredits !== false,
      p_max_credit_cents: input.maxCreditCents ?? null,
    });
  } else {
    r = await callTabRpc(admin, "pay_bill_decline", {
      p_bill_id: billId,
      p_consumer_id: user.id,
      p_version: versioned ? version : 0,
      p_not_mine: action === "not_mine",
    });
  }
  // MESITA-6202: an accept ends the guest's older expired bill under its lock;
  // that ending owes the guest the same ticket_ended notice endTicket writes,
  // whether or not the accept itself went through (too_many_open ends them too).
  if (action === "accept") await tellEnded(admin, r.ended_ids);
  console.log("[consumer-bill-answer]", JSON.stringify({ action, bill_id: billId, outcome: r.ok === true ? r.outcome : r.code }));
  if (r.ok !== true) {
    const refusal = billRefusal(r);
    // The sentence for `accepted` is the waiter's ("The guest already accepted
    // this bill"); a guest who declines or cancels it is the guest.
    if (r.code === "accepted") refusal.body = { ...refusal.body, error: "You already accepted this bill" };
    return json(refusal.body, refusal.status);
  }
  // MESITA-5806, MESITA-5892: a fresh answer moves the visit's status, the
  // bill left open (due) or paid by credit that covers it all;
  // the place's open Monitor re-reads it. A replay ("already") moved
  // nothing. A cancel told it in endTicket.
  if (placeHears(action, r)) await tellPlace(admin, "bill", billId);
  // MESITA-5809: an accept the credit covers paid the bill; SQL wrote the
  // guest's bill_paid row, and its push goes after the answer.
  if (action === "accept" && billPaidBy(r)) runInBackground(sendBillPaidPush(admin, billId));
  // MESITA-8039, One QR: the paid bill is also today's visit on the guest's card.
  if (action === "accept" && billPaidBy(r)) runInBackground(countBillVisit(admin, billId));
  return json({ ok: true, outcome: r.outcome, attempt_id: r.attempt_id ?? null, tab_id: r.tab_id ?? null, status: r.status ?? null });
}

/** The notice and the place's live read for each older bill pay_bill_accept
 *  ended as the timer. Best-effort like endTicket's own: a failure is logged
 *  and never fails the answer, which already moved money. */
async function tellEnded(admin: SupabaseClient, ids: unknown): Promise<void> {
  if (!Array.isArray(ids)) return;
  for (const id of ids) {
    if (!isUuid(id)) continue;
    try {
      const bill = await readBill(admin, id);
      if (!bill) continue;
      await tellGuest(admin, bill, "timer");
      await tellPlace(admin, "bill", bill.id, bill.place_id);
    } catch (e) {
      console.error(`[consumer-bill-answer] ended bill ${id}: ${errorMessage(e)}`);
    }
  }
}

/** Whether the guest's answer changed the bill the place sees: a fresh
 *  accept, whatever status it leaves, or a fresh decline. Pure. */
export function placeHears(action: unknown, r: Record<string, unknown>): boolean {
  if (r.ok !== true) return false;
  return (action === "accept" && r.outcome === "accepted") || ((action === "decline" || action === "not_mine") && r.outcome === "declined");
}

/** THE AWAY READ (MESITA-5940): the guest's screen is leaving with `billId`
 *  live (a locked phone, another app). Their own bill only; stamps them seen
 *  and excuses their silence for the lock allowance (awayBill). Answers the
 *  allowance's end, null when the bill is not theirs or no longer runs.
 *  `atTable` (MESITA-7096): they are paying the waiter, so they are excused
 *  for the rest of the ticket and only its clock ends it. */
export async function guestAway(admin: SupabaseClient, user: { id: string }, billId: unknown, atTable = false): Promise<Response> {
  if (!isUuid(billId)) return json({ ok: false, code: "bad_request", error: "That is not a bill" }, 400);
  const bill = await readBill(admin, billId);
  const awayUntil = bill && bill.consumer_id === user.id ? await awayBill(admin, bill.id, "guest", atTable ? TICKET_MIN * 60 : undefined) : null;
  return json({ ok: true, away_until: awayUntil });
}

/** How long the QR screen says a refused scan (MESITA-5762). */
const CHECKOUT_LIMIT_SHOWN_MS = 120_000;

/** The guest's QR (`mint`) and poll: the bill on screen or the newest live one. */
export async function readGuestPayCode(
  admin: SupabaseClient,
  user: { id: string },
  input: { mint: unknown; billId: unknown; placeId: unknown },
): Promise<Response> {
  const { mint, billId, placeId } = input;
  const nowMs = Date.now();
  let code: { url: string; expires_at: string } | null = null;
  if (mint === true) {
    const c = mintPayCode();
    const r = await callTabRpc(admin, "pay_code_set", { p_consumer_id: user.id, p_token_hash: await hashPayCode(c.token), p_place_id: isUuid(placeId) ? placeId : null });
    if (r.ok !== true) throw new Error("pay_code_set: refused");
    code = { url: c.url, expires_at: String(r.expires_at) };
  }

  let found: BillRow | null = null;
  if (isUuid(billId)) {
    const bill = await readBill(admin, billId);
    if (bill && bill.consumer_id === user.id) found = bill;
  }
  // A bill that ended unpaid gives way to the one the waiter sent after it
  // ("Send again" opens a new row, MESITA-4905). Never to one still open.
  if (found && ["cancelled", "expired"].includes(billState(found, nowMs))) {
    const next = await readGuestActiveBill(admin, user.id, paymentsLivemode(), nowMs);
    if (next && billState(next, nowMs) !== "open") found = next;
  }
  found ??= await readGuestActiveBill(admin, user.id, paymentsLivemode(), nowMs);
  // MESITA-5230: this poll is the guest being here; a waiter gone a minute
  // ends it, and so does the clock (MESITA-5236).
  // MESITA-5715: the grace both obey is the one saved on Admin › Pricing,
  // read once for this poll (only when there is a bill to judge or show).
  const grace = found ? await readPayBillGrace(admin) : null;
  if (found && grace && !found.ended_by && !found.left_by && ["open", "sent", "declined", "accepted"].includes(found.status)) {
    found = await seeBill(admin, found, "guest", grace);
  }
  let bill = null;
  if (found && grace) {
    const [placesRes, topic] = await Promise.all([
      readWalletPlaces(admin, [found.place_id]),
      // MESITA-5740: the bill's Realtime topic while it runs and the flag is on.
      liveBillTopic(admin, found, nowMs),
    ]);
    if (!placesRes.ok) throw new Error(placesRes.error);
    const place = placesRes.places.get(found.place_id);
    const view = guestBillView(found, nowMs, grace);
    bill = {
      ...view,
      place: { id: found.place_id, name: place?.name ?? null, photo_url: place?.photo ?? null },
      topic,
      // MESITA-8096: no card pays a bill. Kept false for the phones that
      // still read it to offer one.
      card_pay: false,
    };
  }
  const waiting = !bill || bill.state === "open" || bill.state === "cancelled" || bill.state === "expired" || bill.state === "paid";
  // MESITA-5762: a waiter's scan was refused for this guest's hourly checkout
  // limit in the last two minutes, and no bill runs: the QR screen says so.
  // Only a hint: a failed read answers false and never fails the poll.
  const checkoutLimit = waiting && bill?.state !== "open"
    ? await limitHitSince(admin, "pay_bill_checkouts_per_guest_hour", limitSubjectId(user.id), new Date(nowMs - CHECKOUT_LIMIT_SHOWN_MS).toISOString()).catch((e) => {
      console.error("consumer-pay-code-get: checkout_limit read failed", e);
      return false;
    })
    : false;
  // `typing` stays null for the apps that still read it: the waiter's digits
  // travel only as the bill topic's `typing` event (MESITA-5812), never in
  // this read (MESITA-5828).
  return json({ ok: true, code, bill, typing: null, checkout_limit: checkoutLimit, server_time: new Date(nowMs).toISOString() });
}
