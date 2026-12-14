// BIDS (MESITA-6542, Bids 1; Pato, 2026-12-09): a guest bids MX$200, MX$500
// or MX$1,000 (in the USA US$20, 50, 100, 200 or 500: the places' currency,
// MESITA-6773, bid-amounts.ts) for credits and sends it to the places they pick (pull only:
// places never push offers; at least two places, MESITA-6646). The bonus
// starts at 50% and falls 2 points a minute down to 20%, then stays there:
// it lives 1 hour, 15 minutes of fall and 45 at 20% (bid_config; MESITA-6777). A place
// accepts by hand; the first that accepts and whose charge succeeds gets the
// money; every other place reads "Taken by another place". What the guest
// paid is spendable at once and the bonus lands 1 hour after the charge
// (BID_BONUS_WAIT_SEC, MESITA-6760; a voucher's waits 3). Mesita's fee is 10% of what the guest
// pays (MESITA-6645), taken at the charge as Stripe's application fee
// (MESITA-6768): the place receives the price less the 10%, and Mesita pays
// the card fee. Collection waits on money_config.collect_fee (fee.ts);
// docs/bids/mesitas-fee.md.
//
// The doors: consumer-bid-send, consumer-bid-card, consumer-bid-cancel,
// consumer-bids-list, business-bid-list, business-bid-accept. Behind the `bids` flag.
// The money rules live in SQL (wallet_bid_* in 20270129150000_bids.sql) and
// the charge in bid-charge.ts. This file is the doors' bodies and the pure
// reads the screens show.

import { isMonitorPeriod, type MonitorPeriod } from "../business/monitor-period.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { isUuid } from "../places/place-id.ts";
import { isPaymentMethodId, ownCard } from "../bills/tab-card.ts";
import { readCustomer } from "../premier/boost.ts";
import { readAccount, stripeStateOf } from "../business/payments.ts";
import { paymentsLivemode, paymentsPublishableKey, paymentsStripeKey, stripeClient, type StripeCall } from "../integrations/stripe/stripe.ts";
import { BID_BONUS_WAIT_SEC, MESITA_FEE_BPS_BID } from "./money.ts";
import { type CardCheck, checkCard } from "./card-check.ts";
import { saleSplit } from "./fee.ts";
import { readMoneyConfig } from "./money-config.ts";
import { purchaseStore, type PurchaseStore } from "./purchase-pi.ts";
import { readPlaceCreditTerms, readPlaceOutstanding } from "./vouchers.ts";
import { chargeBidPurchase } from "./bid-charge.ts";
import { sendBidEndedPush } from "./bid-guest-push.ts";
import { runInBackground } from "../core/background.ts";
import { bidTicketStatus, type TicketStatusKey } from "../tickets/catalog.ts";
import { readVoucherPlace } from "./wallet.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { readPlaces } from "../places/place-read.ts";
import { type Coords, distanceM } from "../bills/pay-places.ts";
import { BID_AMOUNTS_BY_CURRENCY, BID_DEFAULT_CURRENCY, bidBonusCents, bidCurrency, bidCurrencyOf, isAnyBidAmount, isBidAmountIn } from "./bid-amounts.ts";

// MESITA-6773: the amounts live per currency in bid-amounts.ts (one table,
// copied from packages/place-profile by `deno task sync-shared`).

/** What a guest reads on every bid screen (Pato: "Every guest bid screen
 *  says so"): the bonus waits 1 hour (BID_BONUS_WAIT_SEC). */
export const BID_BONUS_WAIT_LINE = "The bonus lands 1 hour after a place accepts.";

/** What the guest reads when the bank refuses their card at Send
 *  (MESITA-6760): no bid went out and no place saw it. */
export const SEND_DECLINED_LINE = "Your card was declined. Use another card.";

/** What the guest reads when the picked places are in two currencies
 *  (MESITA-6773): a bid is in one. */
export const MIXED_CURRENCY_LINE = "A bid is in one currency. Pick places that all take the same one.";

/** What the guest reads when the amount was picked in another currency
 *  than the places take (MESITA-6773). */
export const CURRENCY_MISMATCH_LINE = "These places take another currency. Pick the amount again.";

/** What a place reads when another place won the bid first. */
export const TAKEN_LINE = "Taken by another place";

/** What a place reads when its Accept's charge failed (Bids 0, Q4). */
export const DECLINED_LINE = "The guest's card was declined. This bid is closed.";

/** What a place reads when its own Stripe account is not ready to charge:
 *  before an Accept, and when its account refused the charge (MESITA-6591). */
export const NEEDS_STRIPE_LINE = "Finish connecting Stripe before accepting bids.";

/** What a place reads when Mesita stopped its Accept before any charge
 *  (MESITA-6591: pi_write, fee_moved, or a refusal it can no longer name).
 *  The bid stays open for every place. */
export const RETRY_LINE = "This Accept didn't go through and nothing was charged. The bid is still open: try again.";

/** Whether `v` is a bid amount in `currency` (pesos when none is named). */
export function isBidAmount(v: unknown, currency: string = BID_DEFAULT_CURRENCY): v is number {
  return isBidAmountIn(v, currency);
}

/** The falling bonus at `atMs`, in basis points: the SQL's
 *  wallet_bid_bonus_bps, mirrored for the screens. Pure. */
export function bidBonusBps(
  b: { created_at: string; start_bps: number; floor_bps: number; decay_bps_per_min: number },
  atMs: number,
): number {
  const created = Date.parse(b.created_at);
  const elapsedSec = Number.isFinite(created) ? Math.max(0, (atMs - created) / 1000) : 0;
  const fallen = Math.floor((b.decay_bps_per_min * elapsedSec) / 60);
  return Math.max(b.floor_bps, Math.min(b.start_bps, b.start_bps - fallen));
}

export { bidBonusCents };

/** What the place keeps of the price after Mesita's 10% (MESITA-6645),
 *  before Stripe's fee, which the place pays on its own account.
 *  MX$1,000 → MX$900. Pure. */
export function bidPlaceCents(amountCents: number): number {
  return saleSplit(amountCents, MESITA_FEE_BPS_BID).place_cents;
}

export type BidRow = {
  id: string;
  consumer_id: string | null;
  livemode: boolean;
  currency: string;
  amount_cents: number;
  start_bps: number;
  floor_bps: number;
  decay_bps_per_min: number;
  expires_at: string;
  show_profile: boolean;
  card_pm_id: string;
  status: string;
  accepted_place_id: string | null;
  accepted_at: string | null;
  accepted_bonus_bps: number | null;
  bonus_cents: number | null;
  purchase_id: string | null;
  failure_code: string | null;
  ended_at: string | null;
  created_at: string;
  /** MESITA-6766: the won bid's purchase (wallet_bids.purchase_id), so a
   *  refund or a dispute reads on the ticket; null before a place won it. */
  wallet_purchases?: BidPurchase | null;
};

/** The won bid's purchase as the ticket reads it. */
export type BidPurchase = { status: string; dispute_status: string | null; paid_at: string | null };

const BID_COLUMNS =
  "id, consumer_id, livemode, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, show_profile, card_pm_id, status, accepted_place_id, accepted_at, accepted_bonus_bps, bonus_cents, purchase_id, failure_code, ended_at, created_at, wallet_purchases(status, dispute_status, paid_at)";

/** A bid as a screen reads it, for the guest (no viewer) or one place.
 *  `bonus_bps`, `bonus_cents` and `credit_cents` are the falling numbers
 *  now while the bid is live, and the won numbers once a place accepted. Pure. */
export function bidView(b: BidRow, nowMs: number, viewerPlaceId?: string | null) {
  const won = b.accepted_bonus_bps !== null && (b.status === "accepting" || b.status === "accepted");
  const bps = won ? (b.accepted_bonus_bps as number) : bidBonusBps(b, nowMs);
  const bonus = won && b.bonus_cents !== null ? b.bonus_cents : bidBonusCents(b.amount_cents, bps);
  const acceptedMs = b.accepted_at ? Date.parse(b.accepted_at) : NaN;
  const bonusAt = Number.isFinite(acceptedMs) ? new Date(acceptedMs + BID_BONUS_WAIT_SEC * 1000).toISOString() : null;
  const status = bidTicketStatus({
    status: b.status,
    expires_at: b.expires_at,
    accepted_place_id: b.accepted_place_id,
    bonus_available_at: bonusAt,
    viewer_place_id: viewerPlaceId ?? null,
    purchase_status: b.wallet_purchases?.status ?? null,
    purchase_dispute_status: b.wallet_purchases?.dispute_status ?? null,
    purchase_paid_at: b.wallet_purchases?.paid_at ?? null,
  }, nowMs) as TicketStatusKey<"bid"> | null;
  const left = Math.max(0, Math.floor((Date.parse(b.expires_at) - nowMs) / 1000));
  return {
    id: b.id,
    status,
    amount_cents: b.amount_cents,
    currency: b.currency,
    bonus_bps: bps,
    bonus_cents: bonus,
    credit_cents: b.amount_cents + bonus,
    floor_bps: b.floor_bps,
    decay_bps_per_min: b.decay_bps_per_min,
    created_at: b.created_at,
    expires_at: b.expires_at,
    seconds_left: status === "live" ? left : 0,
    /** MESITA-6770: a place's Accept is running (wallet_bids.status
     *  'accepting'). The status still reads live; the guest's screen says a
     *  place is accepting and hides Cancel and Change card. */
    accepting: status === "live" && b.status === "accepting",
    accepted_at: b.accepted_at,
    bonus_available_at: status === "paid_bonus_pending" || status === "completed" ? bonusAt : null,
  };
}

async function readBid(admin: SupabaseClient, bidId: string): Promise<BidRow | null> {
  const { data, error } = await admin.from("wallet_bids").select(BID_COLUMNS).eq("id", bidId).maybeSingle();
  if (error) throw new Error(`wallet_bids: ${error.message}`);
  return (data as BidRow | null) ?? null;
}

async function bidPlaceIds(admin: SupabaseClient, bidIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (bidIds.length === 0) return out;
  // Paged to the end: up to 150 bids × max_places links can pass PostgREST's
  // 1,000-row cap, and a cut read would undercount "N places competing".
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from("wallet_bid_places").select("bid_id, place_id").in("bid_id", bidIds)
      .order("bid_id").order("place_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`wallet_bid_places: ${error.message}`);
    const rows = (data ?? []) as Array<{ bid_id: string; place_id: string }>;
    for (const r of rows) out.set(r.bid_id, [...(out.get(r.bid_id) ?? []), r.place_id]);
    if (rows.length < PAGE) return out;
  }
}

const NOT_AVAILABLE = { ok: false, code: "not_available", error: "Bids are not available yet." };

/** The numbers a send screen shows before any bid exists. */
async function readRules(admin: SupabaseClient) {
  const { data, error } = await admin.from("bid_config").select("start_bps, floor_bps, decay_bps_per_min, hold_min, min_places, max_places").maybeSingle();
  if (error) throw new Error(`bid_config: ${error.message}`);
  return {
    // An older phone reads only these two: the peso amounts.
    amounts_cents: [...BID_AMOUNTS_BY_CURRENCY[BID_DEFAULT_CURRENCY]],
    currency: BID_DEFAULT_CURRENCY,
    // MESITA-6773: the amounts in each currency bids are on in; a bid's
    // currency is its places'.
    amounts_by_currency: Object.fromEntries(Object.entries(BID_AMOUNTS_BY_CURRENCY).map(([c, list]) => [c, [...list]])),
    ...(data ?? { start_bps: 5000, floor_bps: 2000, decay_bps_per_min: 200, hold_min: 45, min_places: 2, max_places: 10 }),
    bonus_after_sec: BID_BONUS_WAIT_SEC,
    bonus_wait_line: BID_BONUS_WAIT_LINE,
  };
}

// ── The guest ───────────────────────────────────────────────────────────────

/** The send body, checked. */
export function parseBidSend(body: Record<string, unknown>):
  | { ok: true; requestId: string; amountCents: number; currency: string; placeIds: string[]; cardPmId: string; showProfile: boolean }
  | { ok: false; field: string; error: string } {
  if (!isUuid(body.request_id)) return { ok: false, field: "request_id", error: "request_id must be a uuid" };
  // MESITA-6773: the currency the guest saw the amount in. An older phone
  // names none: pesos, so its MX$200 is never read as US$200.
  const currency = body.currency === undefined || body.currency === null ? BID_DEFAULT_CURRENCY : bidCurrency(body.currency);
  if (!currency) return { ok: false, field: "currency", error: "Bids are in MXN or USD" };
  if (!isAnyBidAmount(body.amount_cents) || !isBidAmountIn(body.amount_cents, currency)) {
    return { ok: false, field: "amount_cents", error: currency === "usd" ? "A bid is US$20, US$50, US$100, US$200 or US$500" : "A bid is MX$200, MX$500 or MX$1,000" };
  }
  const ids = body.place_ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !ids.every(isUuid)) {
    return { ok: false, field: "place_ids", error: "Pick at least one place" };
  }
  if (!isPaymentMethodId(body.card_pm_id)) return { ok: false, field: "card_pm_id", error: "Pick a saved card" };
  if (body.show_profile !== undefined && typeof body.show_profile !== "boolean") {
    return { ok: false, field: "show_profile", error: "show_profile must be true or false" };
  }
  return {
    ok: true,
    requestId: body.request_id as string,
    amountCents: body.amount_cents as number,
    currency,
    placeIds: [...new Set(ids as string[])],
    cardPmId: body.card_pm_id as string,
    showProfile: body.show_profile === true,
  };
}

/** What a guest's door answers when the bank did not approve the card, or
 *  null when it did. */
function cardRefusal(door: string, check: CardCheck, publishableKey: string | null): Response | null {
  if (check.status === "ok") return null;
  if (check.status === "declined") {
    console.log(`[${door}]`, JSON.stringify({ outcome: "card_declined", code: check.code }));
    return json({ ok: false, code: "card_declined", error: SEND_DECLINED_LINE }, 409);
  }
  if (!publishableKey) return json({ ok: false, error: "Payments are not available right now" }, 503);
  console.log(`[${door}]`, JSON.stringify({ outcome: "card_action_required" }));
  return json({
    ok: false,
    code: "card_action_required",
    client_secret: check.client_secret,
    publishable_key: publishableKey,
    error: "Your bank wants you to confirm this card.",
  }, 409);
}

/** consumer-bid-send's body after the door's checks. */
export async function sendBid(
  admin: SupabaseClient,
  userId: string,
  input: { requestId: string; amountCents: number; currency?: string; placeIds: string[]; cardPmId: string; showProfile: boolean },
  deps: { stripe?: StripeCall | null; livemode?: boolean; nowMs?: number; publishableKey?: string | null } = {},
): Promise<Response> {
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  const currency = input.currency ?? BID_DEFAULT_CURRENCY;
  const money = await readMoneyConfig(admin);
  if (money.buying_paused) return json({ ok: false, code: "paused", error: "Buying credits is paused for now." }, 409);
  const key = paymentsStripeKey();
  const stripe = deps.stripe ?? (key ? stripeClient(key) : null);
  if (!stripe) return json({ ok: false, error: "Payments are not available right now" }, 503);
  const livemode = deps.livemode ?? paymentsLivemode();

  // The card is checked now, while the guest is here (Bids 0): it must be a
  // card saved on their own customer, and its bank must still accept it
  // (checkCard, below, once the places are known to be good).
  const customer = await readCustomer(admin, userId, livemode);
  if (!customer || !(await ownCard(stripe, customer, input.cardPmId))) {
    return json({ ok: false, code: "card_not_found", error: "That card is not saved on your account" }, 404);
  }

  // Every place must be able to take a card charge now; Accept checks again.
  const { data: accounts, error: accErr } = await admin.from("place_payment_accounts")
    .select("place_id, livemode, charges_enabled").in("place_id", input.placeIds);
  if (accErr) throw new Error(`place_payment_accounts: ${accErr.message}`);
  const charging = new Set(
    ((accounts ?? []) as Array<{ place_id: string; livemode: boolean; charges_enabled: boolean }>)
      .filter((a) => stripeStateOf(a, livemode) === "charging").map((a) => a.place_id),
  );
  const notCharging = input.placeIds.filter((id) => !charging.has(id));
  if (notCharging.length > 0) {
    return json({ ok: false, code: "place_unavailable", place_ids: notCharging, error: "Some of these places can't take bids. Pick others." }, 409);
  }

  // MESITA-6773: one currency per bid, and the guest's amount in it. Read
  // ahead so a mixed pick asks no bank; wallet_bid_open decides again.
  const { data: placeRows, error: curErr } = await readPlaces(admin, "id, currency").in("id", input.placeIds);
  if (curErr) throw new Error(`places: ${curErr.message}`);
  const picked = bidCurrencyOf(((placeRows ?? []) as Array<{ currency: string | null }>).map((p) => p.currency));
  if (!picked.ok && picked.code === "mixed_currency") {
    return json({ ok: false, code: "mixed_currency", place_ids: input.placeIds, error: MIXED_CURRENCY_LINE }, 409);
  }
  if (picked.ok && picked.currency !== currency) {
    return json({ ok: false, code: "currency_mismatch", currency: picked.currency, error: CURRENCY_MISMATCH_LINE }, 409);
  }

  // MESITA-6760: the bank checks the card for MX$0 before any place sees the
  // bid. Accept charges with the guest gone, so a dead card, or one whose bank
  // wants the guest, is settled here.
  const refused = cardRefusal(
    "consumer-bid-send",
    await checkCard(stripe, { customer, paymentMethod: input.cardPmId, consumerId: userId, requestId: input.requestId }),
    deps.publishableKey ?? paymentsPublishableKey(livemode),
  );
  if (refused) return refused;

  const { data, error } = await admin.rpc("wallet_bid_open", {
    p_consumer_id: userId,
    p_request_id: input.requestId,
    p_amount_cents: input.amountCents,
    p_place_ids: input.placeIds,
    p_card_pm_id: input.cardPmId,
    p_show_profile: input.showProfile,
    p_livemode: livemode,
    p_currency: currency,
  });
  if (error) throw new Error(`wallet_bid_open: ${error.message}`);
  const res = data as { ok: boolean; code?: string; bid_id?: string; place_ids?: string[]; max_places?: number; min_places?: number; currency?: string };
  if (!res.ok) {
    switch (res.code) {
      case "mixed_currency":
        // MESITA-6773: one currency per bid.
        return json({ ok: false, code: "mixed_currency", place_ids: res.place_ids ?? [], error: MIXED_CURRENCY_LINE }, 409);
      case "currency_mismatch":
        return json({ ok: false, code: "currency_mismatch", currency: res.currency ?? null, error: CURRENCY_MISMATCH_LINE }, 409);
      case "live_bid":
        return json({ ok: false, code: "live_bid", bid_id: res.bid_id ?? null, error: "You already have a live bid. Cancel it or wait for it to end." }, 409);
      case "place_unavailable":
        return json({ ok: false, code: "place_unavailable", place_ids: res.place_ids ?? [], error: "Some of these places can't take bids. Pick others." }, 409);
      case "too_many_places":
        return json({ ok: false, code: "bad_body", field: "place_ids", max_places: res.max_places ?? null, error: `Pick at most ${res.max_places ?? 10} places` }, 400);
      case "too_few_places":
        // MESITA-6646: a bid is a race, so it goes to at least two places.
        return json({ ok: false, code: "too_few_places", field: "place_ids", min_places: res.min_places ?? null, error: `Pick at least ${res.min_places ?? 2} places` }, 400);
      case "not_configured":
        return json({ ok: false, error: "Bids are not available right now" }, 503);
      default:
        return json({ ok: false, code: "bad_body", field: res.code === "bad_amount" ? "amount_cents" : "place_ids", error: "Check the bid and try again" }, 400);
    }
  }
  const bid = await readBid(admin, res.bid_id as string);
  if (!bid) throw new Error("bid_missing_after_open");
  console.log("[consumer-bid-send]", JSON.stringify({ outcome: "sent", bid_id: bid.id, places: input.placeIds.length }));
  return json({
    ok: true,
    bid: { ...bidView(bid, deps.nowMs ?? Date.now()), place_ids: input.placeIds, show_profile: bid.show_profile, card_pm_id: bid.card_pm_id },
    bonus_wait_line: BID_BONUS_WAIT_LINE,
  });
}

/** The card change's body, checked. */
export function parseBidCard(body: Record<string, unknown>):
  | { ok: true; requestId: string; bidId: string; cardPmId: string }
  | { ok: false; field: string; error: string } {
  if (!isUuid(body.request_id)) return { ok: false, field: "request_id", error: "request_id must be a uuid" };
  if (!isUuid(body.bid_id)) return { ok: false, field: "bid_id", error: "bid_id must be a uuid" };
  if (!isPaymentMethodId(body.card_pm_id)) return { ok: false, field: "card_pm_id", error: "Pick a saved card" };
  return { ok: true, requestId: body.request_id as string, bidId: body.bid_id as string, cardPmId: body.card_pm_id as string };
}

/** Why a bid's card or the bid itself can no longer be touched. */
function notLive(status: string | null | undefined): Response {
  const why = status === "accepting"
    ? "A place is accepting your bid right now."
    : status === "accepted"
    ? "A place already accepted this bid."
    : "This bid already ended.";
  return json({ ok: false, code: "not_live", status: status ?? null, error: why }, 409);
}

/** consumer-bid-card's body (MESITA-6762): another card on the guest's live
 *  bid. The bank approves the new card first; until then, and whenever it
 *  refuses, the bid keeps the card it has. */
export async function changeBidCard(
  admin: SupabaseClient,
  userId: string,
  input: { requestId: string; bidId: string; cardPmId: string },
  deps: { stripe?: StripeCall | null; livemode?: boolean; nowMs?: number; publishableKey?: string | null } = {},
): Promise<Response> {
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  const key = paymentsStripeKey();
  const stripe = deps.stripe ?? (key ? stripeClient(key) : null);
  if (!stripe) return json({ ok: false, error: "Payments are not available right now" }, 503);
  const livemode = deps.livemode ?? paymentsLivemode();

  // Read ahead so a bid that ended asks no bank; the SQL below decides.
  const bid = await readBid(admin, input.bidId);
  if (!bid || bid.consumer_id !== userId || bid.livemode !== livemode) return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  if (bid.status !== "live") return notLive(bid.status);
  if (Date.parse(bid.expires_at) <= (deps.nowMs ?? Date.now())) return notLive("expired");

  const customer = await readCustomer(admin, userId, livemode);
  if (!customer || !(await ownCard(stripe, customer, input.cardPmId))) {
    return json({ ok: false, code: "card_not_found", error: "That card is not saved on your account" }, 404);
  }
  const refused = cardRefusal(
    "consumer-bid-card",
    await checkCard(stripe, { customer, paymentMethod: input.cardPmId, consumerId: userId, requestId: input.requestId }),
    deps.publishableKey ?? paymentsPublishableKey(livemode),
  );
  if (refused) return refused;

  const { data, error } = await admin.rpc("wallet_bid_set_card", { p_consumer_id: userId, p_bid_id: input.bidId, p_card_pm_id: input.cardPmId });
  if (error) throw new Error(`wallet_bid_set_card: ${error.message}`);
  const res = data as { ok: boolean; code?: string; status?: string };
  if (!res.ok) {
    return res.code === "not_live" ? notLive(res.status) : json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  }
  console.log("[consumer-bid-card]", JSON.stringify({ outcome: "changed", bid_id: input.bidId }));
  return json({ ok: true, bid_id: input.bidId, card_pm_id: input.cardPmId });
}

/** consumer-bid-cancel's body: the guest takes back their own live bid. */
export async function cancelBid(admin: SupabaseClient, userId: string, bidId: string): Promise<Response> {
  const { data, error } = await admin.rpc("wallet_bid_cancel", { p_consumer_id: userId, p_bid_id: bidId });
  if (error) throw new Error(`wallet_bid_cancel: ${error.message}`);
  const res = data as { ok: boolean; code?: string; status?: string };
  if (res.ok) return json({ ok: true, status: "cancelled" });
  if (res.code === "not_found") return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  return notLive(res.status);
}

/** A place the guest may pick on Pick places (MESITA-6543): its name,
 *  photo, where it is, how far, and whether the guest saved it (a heart). */
export type BidPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  distance_m: number | null;
  saved: boolean;
  /** MESITA-6773: the place's currency, lower case; a bid's places share one. */
  currency: string;
};

/** How many places Pick places lists at most. */
export const BID_PLACES_CAP = 300;

/** Pick places' order (MESITA-6543): nearest first, a place without a point
 *  after them, then by name. Pure. */
export function orderBidPlaces(rows: BidPlace[]): BidPlace[] {
  return [...rows].sort((a, b) => {
    const da = a.distance_m ?? Number.POSITIVE_INFINITY;
    const db = b.distance_m ?? Number.POSITIVE_INFINITY;
    if (da !== db) return da - db;
    return (a.name ?? "").localeCompare(b.name ?? "");
  });
}

type BidPlaceProfile = { id: string; name: string | null; profile_photo: string | null; address: string | null; state: string | null; currency: string | null; lat: number | null; lng: number | null; closed_at: string | null };
const BID_PLACE_COLUMNS = "id, name, profile_photo, address, state, currency, lat, lng, closed_at";

async function readIdsIn<T>(ids: string[], run: (some: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (const res of await Promise.all(chunked(ids, ID_CHUNK).map((some) => run(some)))) {
    if (res.error) throw new Error(res.error.message);
    out.push(...(res.data ?? []));
  }
  return out;
}

/** The places that take a bid now, wallet_bid_open's rule read ahead (MESITA-6543):
 *  active, in a currency bids are on in (MXN or USD, MESITA-6773), not closed, the Payments › Bids switch on, Mesita's
 *  voucher switch not off, the owner's card payments on (MESITA-6588) and
 *  the Stripe account charging in this universe. Send checks again; this
 *  only lists. */
async function readBidPlaces(admin: SupabaseClient, userId: string, at: Coords | null, livemode: boolean): Promise<BidPlace[]> {
  const { data: accounts, error: accErr } = await admin.from("place_payment_accounts")
    .select("place_id, livemode, charges_enabled").eq("livemode", livemode).eq("charges_enabled", true).limit(5000);
  if (accErr) throw new Error(`place_payment_accounts: ${accErr.message}`);
  const charging = ((accounts ?? []) as Array<{ place_id: string; livemode: boolean; charges_enabled: boolean }>)
    .filter((a) => stripeStateOf(a, livemode) === "charging").map((a) => a.place_id);
  if (charging.length === 0) return [];
  const switchedOn = (await readIdsIn<{ place_id: string }>(charging, (some) => admin.from("place_settings").select("place_id").eq("bids", true)
    .eq("admin_vouchers_off", false).eq("stripe_payments", true).in("place_id", some)))
    .map((r) => r.place_id);
  if (switchedOn.length === 0) return [];
  const profiles = (await readIdsIn<BidPlaceProfile>(
    switchedOn,
    (some) => readPlaces(admin, BID_PLACE_COLUMNS).in("id", some) as unknown as PromiseLike<{ data: BidPlaceProfile[] | null; error: { message: string } | null }>,
  )).filter((p) => p.state === "active" && !p.closed_at && bidCurrency(p.currency) !== null);
  const saved = new Set(
    (await readIdsIn<{ place_id: string }>(profiles.map((p) => p.id), (some) =>
      admin.from("place_activity").select("place_id").eq("consumer_id", userId).eq("kind", "saved").in("place_id", some)))
      .map((r) => r.place_id),
  );
  return orderBidPlaces(profiles.map((p) => ({
    place_id: p.id,
    name: p.name,
    photo: p.profile_photo ?? null,
    address: p.address ?? null,
    lat: p.lat,
    lng: p.lng,
    distance_m: at && p.lat !== null && p.lng !== null ? distanceM(at, { lat: p.lat, lng: p.lng }) : null,
    saved: saved.has(p.id),
    currency: bidCurrency(p.currency) as string,
  }))).slice(0, BID_PLACES_CAP);
}

/** The name and photo of every place on the guest's bids, for the rows and
 *  the ticket (MESITA-6543). A failed read names nothing; the screens say
 *  "a place". */
async function readBidPlaceNames(admin: SupabaseClient, ids: string[]): Promise<Record<string, { name: string | null; photo: string | null }>> {
  const out: Record<string, { name: string | null; photo: string | null }> = {};
  if (ids.length === 0) return out;
  try {
    const rows = await readIdsIn<{ id: string; name: string | null; profile_photo: string | null }>(
      ids,
      (some) => readPlaces(admin, "id, name, profile_photo").in("id", some) as unknown as PromiseLike<{ data: Array<{ id: string; name: string | null; profile_photo: string | null }> | null; error: { message: string } | null }>,
    );
    for (const r of rows) out[r.id] = { name: r.name, photo: r.profile_photo ?? null };
  } catch (err) {
    console.error("[consumer-bids-list] place_names", JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
  }
  return out;
}

/** consumer-bids-list's body: the guest's bids, newest first, the numbers
 *  the send screen shows, and (MESITA-6543) the places Pick places lists
 *  and the names of the places on the bids. */
export async function listGuestBids(admin: SupabaseClient, userId: string, nowMs = Date.now(), at: Coords | null = null): Promise<Response> {
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  const { data, error } = await admin.from("wallet_bids").select(BID_COLUMNS).eq("consumer_id", userId)
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`wallet_bids: ${error.message}`);
  const rows = (data ?? []) as unknown as BidRow[];
  const [places, takers] = await Promise.all([
    bidPlaceIds(admin, rows.map((r) => r.id)),
    readBidPlaces(admin, userId, at, paymentsLivemode()),
  ]);
  const named = new Set<string>();
  for (const ids of places.values()) ids.forEach((id) => named.add(id));
  return json({
    ok: true,
    rules: await readRules(admin),
    places: takers,
    place_names: await readBidPlaceNames(admin, [...named]),
    bids: rows.map((b) => ({
      ...bidView(b, nowMs),
      place_ids: places.get(b.id) ?? [],
      accepted_place_id: b.accepted_place_id,
      show_profile: b.show_profile,
      // The guest's own read only (MESITA-6762): a place never sees it.
      card_pm_id: b.card_pm_id,
    })),
  });
}

// ── The place ───────────────────────────────────────────────────────────────

/** A guest as a place reads them: their first name, last initial and photo
 *  when they chose to show their profile, else "Private guest". */
type GuestFace = { private: true; label: string } | { private: false; name: string; avatar_url: string | null };

async function guestFaces(admin: SupabaseClient, bids: BidRow[]): Promise<Map<string, GuestFace>> {
  const ids = [...new Set(bids.filter((b) => b.show_profile && b.consumer_id).map((b) => b.consumer_id as string))];
  const out = new Map<string, GuestFace>();
  if (ids.length === 0) return out;
  const { data, error } = await admin.from("consumers").select("id, first_name, last_name, avatar_url").in("id", ids);
  if (error) {
    // A name is never worth failing the list: everyone reads private.
    console.error("[business-bid-list] guest_names", JSON.stringify({ error: error.message }));
    return out;
  }
  for (const c of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; avatar_url: string | null }>) {
    const first = (c.first_name ?? "").trim();
    const initial = (c.last_name ?? "").trim().slice(0, 1);
    if (!first) continue;
    out.set(c.id, { private: false, name: initial ? `${first} ${initial}.` : first, avatar_url: c.avatar_url ?? null });
  }
  return out;
}

const PRIVATE_GUEST: GuestFace = { private: true, label: "Private guest" };

/** The place's room under its credit lines now: limit − outstanding. */
async function placeAvailableCents(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<{ available_cents: number; limit_cents: number } | null> {
  try {
    const [terms, outstanding] = await Promise.all([
      readPlaceCreditTerms(admin, placeId, livemode),
      readPlaceOutstanding(admin, placeId, currency, livemode),
    ]);
    const limit = terms.limitCents ?? 0;
    return { available_cents: Math.max(0, Math.min(limit, limit - outstanding)), limit_cents: limit };
  } catch (err) {
    console.error("[business-bid-list] credit_room", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

/** The place's currency, lower case (MESITA-6773): its bids, its credit
 *  room and its four numbers are in it. A failed or empty read is pesos. */
async function readPlaceBidCurrency(admin: SupabaseClient, placeId: string): Promise<string> {
  const { data, error } = await readPlaces(admin, "id, currency").eq("id", placeId).maybeSingle();
  if (error) console.error("[business-bid-list] place_currency", JSON.stringify({ place_id: placeId, error: error.message }));
  const c = (data as { currency?: string | null } | null)?.currency;
  return typeof c === "string" && /^[a-z]{3}$/i.test(c) ? c.toLowerCase() : BID_DEFAULT_CURRENCY;
}

/** How many history rows one business-bid-list read returns. */
export const BID_HISTORY_PAGE = 50;

/** The history cursor: the last row's raw created_at string and id. */
export type BidCursor = { created_at: string; id: string };

const ISO_TS = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)?$/;

/** business-bid-list's `scope` and `before`, checked. `scope: "live"` is the
 *  light read (the menu badge, the 5 s poll): the live bids and the credit
 *  room only. Pure. */
export function parseBidListBody(body: Record<string, unknown>):
  | { ok: true; scope: "live" | "full"; before: BidCursor | null; period: MonitorPeriod }
  | { ok: false; field: string; error: string } {
  const scope = body.scope ?? "full";
  if (scope !== "live" && scope !== "full") return { ok: false, field: "scope", error: "scope must be live or full" };
  // MESITA-6754: History and the four numbers follow the page's period.
  if (body.period != null && !isMonitorPeriod(body.period)) return { ok: false, field: "period", error: "period must be 7d, 30d, 90d or all" };
  const period: MonitorPeriod = isMonitorPeriod(body.period) ? body.period : "all";
  const b = body.before;
  if (b === undefined || b === null) return { ok: true, scope, before: null, period };
  if (typeof b !== "object" || Array.isArray(b)) return { ok: false, field: "before", error: "before must be { created_at, id }" };
  const { created_at, id } = b as Record<string, unknown>;
  if (typeof created_at !== "string" || !ISO_TS.test(created_at) || !Number.isFinite(Date.parse(created_at)) || !isUuid(id)) {
    return { ok: false, field: "before", error: "before must be { created_at, id } from the last page" };
  }
  return { ok: true, scope, before: { created_at, id: id as string }, period };
}

/** One bid sent to the place, as the four numbers read it. */
export type PlaceBidStatRow = {
  status: string;
  expires_at: string;
  accepted_place_id: string | null;
  amount_cents: number;
  bonus_cents: number | null;
  /** The won purchase's status; a refunded (or partly refunded) purchase
   *  leaves the numbers. */
  purchase_status: string | null;
  /** When the guest sent it (MESITA-6754: the period cuts on this). */
  created_at?: string;
};

/** Monitor › Bids' four numbers, from every bid ever sent to the place.
 *  Live now: live and not yet past expires_at. Accepted: won by this place,
 *  not refunded. You received: Σ 90% of those prices. Credit you gave:
 *  Σ price + bonus, of it the bonus. Ended: the rows History lists (status
 *  past live/accepting). Pure. */
export function placeBidStats(rows: PlaceBidStatRow[], placeId: string, nowMs: number) {
  let live = 0, ended = 0, accepted = 0, received = 0, credit = 0, bonus = 0;
  for (const r of rows) {
    if (r.status === "live" && Date.parse(r.expires_at) > nowMs) live++;
    // What History can ever list: every bid whose row has left live/accepting
    // (History's "Showing N of M").
    if (r.status !== "live" && r.status !== "accepting") ended++;
    if (r.status !== "accepted" || r.accepted_place_id !== placeId) continue;
    if (r.purchase_status === "refunded" || r.purchase_status === "partly_refunded") continue;
    const b = r.bonus_cents ?? 0;
    accepted++;
    received += bidPlaceCents(r.amount_cents);
    credit += r.amount_cents + b;
    bonus += b;
  }
  return { live, sent: rows.length, ended, accepted, received_cents: received, credit_cents: credit, bonus_cents: bonus };
}

/** Every bid ever sent to the place, read page by page to the end (so the
 *  numbers stay exact past PostgREST's 1,000-row cap). */
async function readPlaceBidStatRows(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<PlaceBidStatRow[]> {
  const out: PlaceBidStatRow[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from("wallet_bid_places")
      .select("bid_id, wallet_bids!inner(status, expires_at, accepted_place_id, amount_cents, bonus_cents, created_at, livemode, wallet_purchases(status))")
      .eq("place_id", placeId).eq("wallet_bids.livemode", livemode)
      .order("bid_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`wallet_bid_places: ${error.message}`);
    const rows = (data ?? []) as unknown as Array<{ wallet_bids: Omit<PlaceBidStatRow, "purchase_status"> & { wallet_purchases: { status: string } | null } }>;
    for (const r of rows) {
      const b = r.wallet_bids;
      out.push({
        status: b.status,
        expires_at: b.expires_at,
        accepted_place_id: b.accepted_place_id,
        amount_cents: b.amount_cents,
        bonus_cents: b.bonus_cents,
        purchase_status: b.wallet_purchases?.status ?? null,
        created_at: b.created_at,
      });
    }
    if (rows.length < PAGE) return out;
  }
}

/** A bid's story as the Business ticket shows it: sent, accepted, the bonus
 *  lands, ended. Only the steps that happened (or, for the bonus, will). Pure. */
export function bidTimeline(b: BidRow, view: ReturnType<typeof bidView>) {
  const out: Array<{ key: "sent" | "accepted" | "bonus" | "ended"; at: string }> = [{ key: "sent", at: b.created_at }];
  if (view.status === "taken") {
    if (b.ended_at) out.push({ key: "ended", at: b.ended_at });
    return out;
  }
  if (b.accepted_at && (view.status === "paid_bonus_pending" || view.status === "completed")) {
    out.push({ key: "accepted", at: b.accepted_at });
    if (view.bonus_available_at) out.push({ key: "bonus", at: view.bonus_available_at });
    return out;
  }
  // MESITA-6766: a refunded or disputed bid was won; its status box says
  // what happened to the money after, and no bonus step is promised.
  if (b.accepted_at && (view.status === "refunded" || view.status === "disputed")) {
    out.push({ key: "accepted", at: b.accepted_at });
    return out;
  }
  if (view.status === "expired") out.push({ key: "ended", at: b.ended_at ?? b.expires_at });
  else if (view.status === "cancelled" || view.status === "failed") out.push({ key: "ended", at: b.ended_at ?? b.created_at });
  return out;
}

/** business-bid-accept's 403 owner_only (MESITA-6771): an editor reads the
 *  list but never accepts; the apps grey Accept with the same rule. */
export const OWNER_ONLY_LINE = "Viewers can't accept a bid.";

/** business-bid-list's body. `live`: the bids this place can accept now
 *  (status Live as it reads them), oldest first. `scope: "full"` adds `history` (every
 *  ended bid, newest first, BID_HISTORY_PAGE at a time, `next` the cursor
 *  for the page after) and `stats` (the four numbers). */
export async function listPlaceBids(
  admin: SupabaseClient,
  placeId: string,
  opts: { scope: "live" | "full"; before: BidCursor | null; since?: Date | null; canAccept?: boolean } = { scope: "full", before: null },
  nowMs = Date.now(),
): Promise<Response> {
  // MESITA-6771: whether this caller may press Accept (canEdit since
  // MESITA-6944, decided by the door). False, the apps grey Accept with OWNER_ONLY_LINE.
  const canAccept = opts.canAccept === true;
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  const livemode = paymentsLivemode();
  const sentHere = () =>
    admin.from("wallet_bids").select(`${BID_COLUMNS}, wallet_bid_places!inner(place_id)`)
      .eq("wallet_bid_places.place_id", placeId).eq("livemode", livemode);

  const liveQ = sentHere().in("status", ["live", "accepting"]).order("created_at", { ascending: false }).limit(100);
  const full = opts.scope === "full";
  let historyQ = full ? sentHere().not("status", "in", "(live,accepting)") : null;
  // MESITA-6754: the page's period cuts History and the four numbers.
  const since = opts.since ?? null;
  if (historyQ && since) historyQ = historyQ.gte("created_at", since.toISOString());
  if (historyQ && opts.before) {
    const ts = `"${opts.before.created_at}"`;
    historyQ = historyQ.or(`created_at.lt.${ts},and(created_at.eq.${ts},id.lt.${opts.before.id})`);
  }
  // MESITA-6773: the place's own currency, for the credit room and the
  // four numbers (a place's bids are all in it).
  const currency = await readPlaceBidCurrency(admin, placeId);
  const [liveRes, histRes, room, statRows] = await Promise.all([
    liveQ,
    historyQ ? historyQ.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(BID_HISTORY_PAGE) : null,
    placeAvailableCents(admin, placeId, currency, livemode),
    full ? readPlaceBidStatRows(admin, placeId, livemode) : null,
  ]);
  if (liveRes.error) throw new Error(`wallet_bids: ${liveRes.error.message}`);
  if (histRes?.error) throw new Error(`wallet_bids: ${histRes.error.message}`);
  const liveRows = (liveRes.data ?? []) as unknown as BidRow[];
  const histRows = (histRes?.data ?? []) as unknown as BidRow[];
  const all = [...liveRows, ...histRows];
  const [faces, counts] = await Promise.all([guestFaces(admin, all), bidPlaceIds(admin, all.map((b) => b.id))]);

  const shape = (b: BidRow) => {
    const view = bidView(b, nowMs, placeId);
    const placeCents = bidPlaceCents(b.amount_cents);
    return {
      ...view,
      place_cents: placeCents,
      // Mesita's 10%, taken at the charge (MESITA-6768): price − place_cents.
      fee_cents: b.amount_cents - placeCents,
      // The credit the place gives beyond the cash it gets (the Accept
      // window's red "You give away"): credit − 90% of the price.
      give_cents: view.credit_cents - placeCents,
      status_label: view.status === "taken" ? TAKEN_LINE : null,
      // Whether the place's room holds the full credit now; Accept decides.
      fits: room ? view.credit_cents <= room.available_cents : null,
      places_count: (counts.get(b.id) ?? []).length,
      timeline: bidTimeline(b, view),
      guest: (b.show_profile && b.consumer_id ? faces.get(b.consumer_id) : null) ?? PRIVATE_GUEST,
    };
  };
  // Oldest first (MESITA-6791): the bid closing soonest is on top. The read
  // itself stays newest first, so its limit never drops a fresh bid for rows
  // already past their time.
  const live = liveRows.map(shape).filter((v) => v.status === "live").reverse();
  if (!full) return json({ ok: true, scope: "live", can_accept: canAccept, currency, place_credit: room, live });

  const last = histRows.length === BID_HISTORY_PAGE ? histRows[histRows.length - 1] : null;
  return json({
    ok: true,
    scope: "full",
    can_accept: canAccept,
    currency,
    place_credit: room,
    live,
    history: histRows.map(shape),
    next: last ? { created_at: last.created_at, id: last.id } : null,
    stats: placeBidStats(
      since ? (statRows ?? []).filter((r) => !r.created_at || Date.parse(r.created_at) >= since.getTime()) : (statRows ?? []),
      placeId,
      nowMs,
    ),
  });
}

/** What business-bid-accept needs besides the database: Stripe and the clock
 *  (the tests pass their own). */
export type AcceptDeps = { stripe?: StripeCall | null; livemode?: boolean; nowMs?: number; store?: PurchaseStore };

/** business-bid-accept's body: the place presses Accept. The bid's lock, the
 *  place's room and the purchase row first (wallet_bid_accept_open), then the
 *  off-session charge (bid-charge.ts); the win is written only after the
 *  charge succeeded (wallet_bid_accept_close). */
export async function acceptBid(admin: SupabaseClient, placeId: string, bidId: string, deps: AcceptDeps = {}): Promise<Response> {
  if (!(await flagOn(admin, "bids"))) return json(NOT_AVAILABLE, 404);
  // MESITA-6588: the money kill switch stops an Accept as it stops a Send;
  // an Accept charges the guest's card for credit.
  const money = await readMoneyConfig(admin);
  if (money.buying_paused) return json({ ok: false, code: "paused", error: "Buying credits is paused for now." }, 409);
  const livemode = deps.livemode ?? paymentsLivemode();
  const key = paymentsStripeKey();
  const stripe = deps.stripe ?? (key ? stripeClient(key) : null);
  if (!stripe) return json({ ok: false, error: "Payments are not available right now" }, 503);
  const nowMs = deps.nowMs ?? Date.now();

  const bid = await readBid(admin, bidId);
  if (!bid) return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  if (bid.livemode !== livemode) return json({ ok: false, code: "not_found", error: "Bid not found" }, 404);
  const account = await readAccount(admin, placeId);
  if (!account || stripeStateOf(account, livemode) !== "charging") {
    return json({ ok: false, code: "needs_stripe", error: NEEDS_STRIPE_LINE }, 409);
  }

  const { data, error } = await admin.rpc("wallet_bid_accept_open", {
    p_bid_id: bidId,
    p_place_id: placeId,
    p_stripe_account_id: account.stripe_account_id,
  });
  if (error) throw new Error(`wallet_bid_accept_open: ${error.message}`);
  const open = data as {
    ok: boolean;
    code?: string;
    status?: string;
    purchase_id?: string;
    consumer_id?: string;
    card_pm_id?: string;
    currency?: string;
  };
  if (!open.ok) return acceptRefusal(open.code ?? "unknown");

  const store = deps.store ?? purchaseStore(admin);
  const purchaseId = open.purchase_id as string;
  type Moved = { ok?: boolean; code?: string; status?: string } | null;
  // MESITA-6591: the close names this press's purchase, so a stale press
  // never ends a bid that went back to live and was taken on another
  // purchase (by another place, or this one again).
  const close = async (outcome: "accepted" | "failed", code?: string): Promise<Moved> => {
    const { data: closed, error: closeErr } = await admin.rpc("wallet_bid_accept_close", {
      p_bid_id: bidId,
      p_outcome: outcome,
      p_code: code ?? null,
      p_purchase_id: purchaseId,
    });
    if (closeErr) throw new Error(`wallet_bid_accept_close: ${closeErr.message}`);
    return closed as Moved;
  };
  /** The line for a press whose purchase the bid no longer names: the bid
   *  moved on without it (released place-side, then live, taken or ended).
   *  `live` answers the caller's place-side line. */
  const movedOn = async (line: Response) => {
    const now = await readBid(admin, bidId);
    switch (now?.status) {
      case "live":
        return line;
      case "expired":
      case "cancelled":
      case "failed":
        return acceptRefusal(now.status);
      case "accepting":
      case "accepted":
        return now.accepted_place_id === placeId
          ? json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409)
          : acceptRefusal("taken");
      default:
        return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
    }
  };
  const retry = () => json({ ok: false, code: "try_again", error: RETRY_LINE }, 409);
  const won = async () => {
    const closed = await close("accepted");
    if (closed && closed.ok === false && closed.code === "not_accepting") {
      console.error("[business-bid-accept]", JSON.stringify({ outcome: "paid_moved_on", bid_id: bidId, place_id: placeId, purchase_id: purchaseId }));
      return await movedOn(retry());
    }
    const after = await readBid(admin, bidId);
    console.log("[business-bid-accept]", JSON.stringify({ outcome: "accepted", bid_id: bidId, place_id: placeId, purchase_id: purchaseId }));
    return json({ ok: true, status: "accepted", bid: after ? { ...bidView(after, nowMs, placeId), place_cents: bidPlaceCents(after.amount_cents) } : null });
  };
  const lost = async (code: string) => {
    const closed = await close("failed", code);
    if (closed && closed.ok === false && closed.code === "not_accepting") {
      console.log("[business-bid-accept]", JSON.stringify({ outcome: "moved_on", bid_id: bidId, place_id: placeId, code }));
      return await movedOn(retry());
    }
    console.log("[business-bid-accept]", JSON.stringify({ outcome: "failed", bid_id: bidId, place_id: placeId, code }));
    // MESITA-6767: the guest hears it now (the row is the close's own,
    // written by trigger); the minute cron is the net.
    if (closed?.ok) runInBackground(sendBidEndedPush(admin, bidId));
    return json({ ok: false, code: "card_declined", error: DECLINED_LINE }, 409);
  };
  /** MESITA-6591: a place-side refusal ends this place's Accept, not the
   *  bid: wallet_bid_accept_release puts it back to live for every place
   *  (only while the purchase was released place-side). Answers the
   *  release's own reply. */
  const release = async (code: string): Promise<Moved> => {
    const { data: rel, error: relErr } = await admin.rpc("wallet_bid_accept_release", { p_bid_id: bidId, p_place_id: placeId });
    if (relErr) throw new Error(`wallet_bid_accept_release: ${relErr.message}`);
    const answer = rel as Moved;
    console.log("[business-bid-accept]", JSON.stringify({ outcome: answer?.ok ? "place_refused" : "release_refused", bid_id: bidId, place_id: placeId, code, release: answer?.code ?? null }));
    return answer;
  };
  if (open.status === "accepted") return await won();

  const place = await readVoucherPlace(admin, placeId);
  const charge = await chargeBidPurchase(store, stripe, {
    purchaseId,
    bidId,
    // MESITA-6590: the saved card is checked on a first charge only, inside
    // chargeBidPurchase. A replay whose row names a PaymentIntent reads that
    // charge on Stripe, so a card removed after it was charged never closes
    // a paid bid as declined.
    guestCustomer: async () => {
      const customer = await readCustomer(admin, open.consumer_id as string, livemode);
      return customer && (await ownCard(stripe, customer, open.card_pm_id as string)) ? customer : null;
    },
    platformPm: open.card_pm_id as string,
    // MESITA-6773: the bid's own currency (its places'), never a constant.
    currency: (open.currency ?? bid.currency).toLowerCase(),
    placeId,
    placeName: place.ok ? place.place?.name ?? null : null,
    consumerId: open.consumer_id as string,
    nowMs,
    collectFee: money.collect_fee,
  });
  switch (charge.outcome) {
    case "succeeded":
      return await won();
    case "failed": {
      // A replay of a row an earlier press released place-side reads as
      // `purchase_failed`: the release decides (it applies only to a row
      // released `bid_place:*`), else the bid fails as before.
      // A bid this place no longer holds (released place-side by a twin
      // press or the cron, then live, taken or ended) is never failed by
      // this press: it reads where the bid stands.
      if (charge.code === "purchase_failed") {
        const rel = await release(charge.code);
        if (rel?.ok) return retry();
        if (rel?.code === "not_accepting") return await movedOn(retry());
      }
      return await lost(charge.code);
    }
    case "place_refused": {
      const line = charge.code === "pi_write" || charge.code === "fee_moved"
        ? retry()
        : json({ ok: false, code: "needs_stripe", error: NEEDS_STRIPE_LINE }, 409);
      const rel = await release(charge.code);
      if (rel?.ok) return line;
      // The cron (or a twin press) released the bid first: live again, so the
      // place still reads about its own Stripe.
      if (rel?.code === "not_accepting") return await movedOn(line);
      // Not released: a twin press named a PaymentIntent on the row meanwhile
      // (the release fails only an uncharged row); that press decides.
      return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
    }
    case "processing":
      // The bank has not answered yet: no win is shown; the minute cron
      // settles the bid once the purchase settles.
      return json({ ok: true, status: "processing", error: "The guest's payment is still going through." }, 202);
    case "in_progress":
      return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
  }
}

/** The refusal a place reads for each wallet_bid_accept_open code. Pure. */
export function acceptRefusal(code: string): Response {
  switch (code) {
    case "not_found":
      return json({ ok: false, code, error: "Bid not found" }, 404);
    case "taken":
      return json({ ok: false, code, error: TAKEN_LINE }, 409);
    case "expired":
      return json({ ok: false, code, error: "This bid expired." }, 409);
    case "cancelled":
      return json({ ok: false, code, error: "The guest cancelled this bid." }, 409);
    case "failed":
      return json({ ok: false, code, error: DECLINED_LINE }, 409);
    case "place_cap":
      return json({ ok: false, code, error: "Your credit line has not enough credit available for this bid." }, 409);
    case "place_off":
      return json({ ok: false, code, error: "This place can't accept bids right now." }, 409);
    case "no_account":
    case "currency_mismatch":
      return json({ ok: false, code, error: "This place can't accept this bid." }, 409);
    default:
      return json({ ok: false, code: "in_progress", error: "This bid is already being accepted." }, 409);
  }
}
