// The guest's side of the waiter-led bill: the answer to a bill
// (consumer-bill-answer) and the QR and poll (consumer-pay-code-get),
// MESITA-5448. The callers checked the body; these throw on a failed read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { callTabRpc, hashTabToken, mintTabToken } from "./tab.ts";
import { readWalletPlaces } from "../wallet/wallet.ts";
import { readMoneyConfig, readPayBillGrace } from "../wallet/money-config.ts";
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
import { billCardGate, billCardStore, leaveBillCard, pollBillCard, runBillCard } from "./bill-card.ts";
import { ownCard } from "./tab-card.ts";
import { readAccount } from "../business/payments.ts";
import { readSettings } from "../business/payments-settings.ts";
import { readCustomer } from "../consumers/stripe-customer.ts";
import { paymentsLivemode, paymentsPublishableKey, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";

/** The guest's `action` on `billId`; `version` is the one on screen.
 *  `useCredits` false is their credits switch off (MESITA-7096). */
export async function answerBill(
  admin: SupabaseClient,
  user: { id: string },
  input: { billId: string; action: unknown; version: unknown; useCredits?: boolean },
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
  // MESITA-6653: a card bill still confirming is read on Stripe now, so the
  // phone that finished a 3-D Secure sees it paid (the webhook and the cron
  // are the other two settle paths). Best-effort, under a short budget.
  if (found && found.tender === "card" && found.status === "accepted" && found.charging_at) {
    const key = paymentsStripeKey();
    if (key) {
      const settled = await pollBillCard(admin, stripeClient(key), found, nowMs);
      if (settled && settled !== "pending") found = (await readBill(admin, found.id)) ?? found;
    }
  }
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
      // MESITA-6656: the Payment step offers Pay by card only where the place
      // takes it (the gate consumer-bill-answer's card Pay runs). Read on the
      // Payment step alone; false elsewhere and on a failed read.
      card_pay: view.state === "sent" ? await cardPayHere(admin, found) : false,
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

/** Whether a sent bill can be paid by card here now (MESITA-6656): the same
 *  gate as the card Pay (billCardGate). Never throws: a failed read is false,
 *  and the card Pay repeats the gate anyway. */
async function cardPayHere(admin: SupabaseClient, bill: BillRow): Promise<boolean> {
  try {
    const livemode = paymentsLivemode();
    if (bill.livemode !== livemode) return false;
    const [settings, account] = await Promise.all([readSettings(admin, bill.place_id), readAccount(admin, bill.place_id)]);
    return billCardGate(settings, account, livemode).ok;
  } catch (err) {
    console.error("consumer-pay-code-get: card_pay read failed", String(err).slice(0, 200));
    return false;
  }
}

/** PAY ANOTHER WAY (MESITA-6799): the guest left the bank's check and wants
 *  the bill back now, not when the cron cancels it ten minutes later. */
export async function leaveCard(admin: SupabaseClient, user: { id: string }, billId: string): Promise<Response> {
  const bill = await readBill(admin, billId);
  if (!bill || bill.consumer_id !== user.id || bill.livemode !== paymentsLivemode()) return json({ ok: false, code: "gone", error: "This bill is gone" }, 404);
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "try_again", error: "Card payments are unavailable. Try again." }, 503);
  const outcome = await leaveBillCard(admin, stripeClient(key), bill, Date.now());
  console.log("[consumer-bill-answer]", JSON.stringify({ action: "other_way", bill_id: bill.id, outcome }));
  if (outcome === "confirming") return json({ ok: false, code: "confirming", error: "Your bank is confirming this payment. Wait a moment." }, 409);
  // A paid one was told by settlePaidPayment.
  if (outcome === "released") await tellPlace(admin, "bill", bill.id);
  return json({ ok: true, outcome });
}

/** The guest's Pay by card (MESITA-6653), DORMANT: refused (card_off) unless
 *  the place's pay_cards switch is On and its Stripe account charges. The
 *  card is one saved on the guest's own platform customer. bill-card.ts does
 *  the rest; this answers it as consumer-bill-answer does. */
export async function answerBillCard(
  admin: SupabaseClient,
  user: { id: string },
  input: { billId: string; version: number; cardPmId: string; useCredits?: boolean },
): Promise<Response> {
  const bill = await readBill(admin, input.billId);
  if (!bill || bill.consumer_id !== user.id) return json({ ok: false, code: "gone", error: "This bill is gone" }, 404);
  const livemode = paymentsLivemode();
  if (bill.livemode !== livemode) return json({ ok: false, code: "gone", error: "This bill is gone" }, 404);
  const [settings, account, ended] = await Promise.all([readSettings(admin, bill.place_id), readAccount(admin, bill.place_id), commerceEnded(admin, bill.place_id)]);
  if (ended) return json(COMMERCE_ENDED_GUEST, 409);
  const gate = billCardGate(settings, account, livemode);
  if (!gate.ok) return json({ ok: false, code: gate.code, error: gate.error }, gate.status);
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "try_again", error: "Card payments are unavailable. Pay at the table." }, 503);
  const stripe = stripeClient(key);
  const customer = await readCustomer(admin, user.id, livemode);
  if (!customer || !(await ownCard(stripe, customer, input.cardPmId))) {
    return json({ ok: false, code: "card_not_found", error: "That card is not saved on your account" }, 404);
  }
  const [places, money] = await Promise.all([readWalletPlaces(admin, [bill.place_id]), readMoneyConfig(admin)]);
  const r = await runBillCard(billCardStore(admin), stripe, {
    billId: bill.id,
    consumerId: user.id,
    version: input.version,
    tokenHash: await hashTabToken(mintTabToken()),
    account: gate.account,
    customer,
    platformPm: input.cardPmId,
    publishableKey: paymentsPublishableKey(livemode),
    placeName: places.ok ? places.places.get(bill.place_id)?.name ?? null : null,
    collectFee: money.collect_fee,
    useCredits: input.useCredits !== false,
  });
  console.log("[consumer-bill-answer]", JSON.stringify({ action: "accept", tender: "card", bill_id: bill.id, outcome: r.ok ? r.status : r.code }));
  if (!r.ok) return json({ ok: false, code: r.code, error: r.error, ...(r.detail ?? {}) }, r.status);
  // A fresh accept moves the visit on the place's Monitor; a paid one was
  // told (and the guest pushed) by settlePaidPayment.
  if (r.outcome === "accepted") await tellPlace(admin, "bill", bill.id);
  return json({ ok: true, outcome: r.outcome, attempt_id: r.attempt_id, tab_id: r.status === "closed" ? bill.id : null, status: r.status, card: r.card });
}
