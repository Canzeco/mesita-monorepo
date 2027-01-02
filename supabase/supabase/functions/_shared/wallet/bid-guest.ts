// BIDS (MESITA-6542): the guest's doors' bodies: consumer-bid-send,
// consumer-bid-card, consumer-bid-cancel and consumer-bids-list (with the
// places Pick places lists). Split out of bids.ts (MESITA-7035).

import { errorMessage } from "../core/errors.ts";
import { placesAwaitingSignature } from "./voucher-limit.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { isUuid } from "../places/place-id.ts";
import { isPaymentMethodId, ownCard } from "../bills/tab-card.ts";
import { readCustomer } from "../consumers/stripe-customer.ts";
import { stripeStateOf } from "../business/payments-stripe-state.ts";
import { paymentsLivemode, paymentsPublishableKey, paymentsStripeKey, stripeClient, type StripeCall } from "../integrations/stripe/stripe.ts";
import { type CardCheck, checkCard } from "./card-check.ts";
import { readMoneyConfig } from "./money-config.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { readPlaces } from "../places/place-read.ts";
import { type Coords, distanceM } from "../bills/pay-places.ts";
import { BID_DEFAULT_CURRENCY, bidCurrency, bidCurrencyOf, isAnyBidAmount, isBidAmountIn } from "./bid-amounts.ts";
import { BID_COLUMNS, bidPlaceLinks, type BidRow, bidView, guestPlaceAnswer, NOT_AVAILABLE, readBid } from "./bid-view.ts";
import { BID_BONUS_WAIT_LINE, bidsLeftBySize, readRules } from "./bids.ts";
import type { BidSize } from "./bid-amounts.ts";

/** What the guest reads when the bank refuses their card at Send
 *  (MESITA-6760): no bid went out and no place saw it. */
const SEND_DECLINED_LINE = "Your card was declined. Use another card.";

/** What the guest reads when the picked places are in two currencies
 *  (MESITA-6773): a bid is in one. */
const MIXED_CURRENCY_LINE = "A bid is in one currency. Pick places that all take the same one.";

/** What the guest reads when the amount was picked in another currency
 *  than the places take (MESITA-6773). */
const CURRENCY_MISMATCH_LINE = "These places take another currency. Pick the amount again.";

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
    return { ok: false, field: "amount_cents", error: currency === "usd" ? "A bid is US$10 or US$100" : "A bid is MX$200 or MX$2,000" };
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
  // MESITA-7108: nor a place whose new owner has not signed the Partner agreement.
  const unsigned = await placesAwaitingSignature(admin, input.placeIds);
  const notCharging = input.placeIds.filter((id) => !charging.has(id) || unsigned.has(id));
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
  const res = data as { ok: boolean; code?: string; reason?: string; bid_id?: string; place_ids?: string[]; max_places?: number; min_places?: number; currency?: string };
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
        // MESITA-7662: `no_bids_left` names the places whose room does not
        // hold this size; any other, the places that stopped taking bids.
        return json({
          ok: false,
          code: "place_unavailable",
          reason: res.reason ?? null,
          place_ids: res.place_ids ?? [],
          error: res.reason === "no_bids_left" ? "Some of these places have no bids of this size left. Pick others." : "Some of these places can't take bids. Pick others.",
        }, 409);
      case "too_many_places":
        return json({ ok: false, code: "bad_body", field: "place_ids", max_places: res.max_places ?? null, error: `Pick at most ${res.max_places ?? 20} places` }, 400);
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
  /** MESITA-7662: how many Small and Big bids its room still holds; with 0
   *  of a size the place cannot be picked for it. */
  bids_left: Record<BidSize, number>;
};

/** How many places Pick places lists at most. */
const BID_PLACES_CAP = 300;

/** Pick places' order (MESITA-6543): nearest first, a place without a point
 *  after them, then by name. Pure. */
function orderBidPlaces(rows: BidPlace[]): BidPlace[] {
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
async function readBidPlaces(
  admin: SupabaseClient,
  userId: string,
  at: Coords | null,
  livemode: boolean,
  cfg: { small_bonus_bps: number; big_bonus_bps: number },
): Promise<BidPlace[]> {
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
  const unsigned = new Set((await Promise.all(chunked(switchedOn, ID_CHUNK).map((some) => placesAwaitingSignature(admin, some)))).flatMap((x) => [...x]));
  const profiles = (await readIdsIn<BidPlaceProfile>(
    switchedOn,
    (some) => readPlaces(admin, BID_PLACE_COLUMNS).in("id", some) as unknown as PromiseLike<{ data: BidPlaceProfile[] | null; error: { message: string } | null }>,
  )).filter((p) => p.state === "active" && !p.closed_at && !unsigned.has(p.id) && bidCurrency(p.currency) !== null);
  const saved = new Set(
    (await readIdsIn<{ place_id: string }>(profiles.map((p) => p.id), (some) =>
      admin.from("place_activity").select("place_id").eq("consumer_id", userId).eq("kind", "saved").in("place_id", some)))
      .map((r) => r.place_id),
  );
  // MESITA-7662: each place's room (its balance limit less what it owes),
  // which is its bids left. A failed read is no room: the place lists but
  // cannot be picked, and Send would refuse it anyway.
  const rooms = new Map<string, number>();
  for (const some of chunked(profiles.map((p) => p.id), ID_CHUNK)) {
    const { data: roomRows, error: roomErr } = await admin.rpc("wallet_bid_places_room", { p_place_ids: some, p_livemode: livemode });
    if (roomErr) {
      console.error("[consumer-bids-list] place_room", JSON.stringify({ error: roomErr.message }));
      continue;
    }
    for (const r of (roomRows ?? []) as Array<{ place_id: string; room_cents: number | string }>) rooms.set(r.place_id, Number(r.room_cents));
  }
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
    bids_left: bidsLeftBySize(rooms.get(p.id) ?? 0, bidCurrency(p.currency) as string, cfg),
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
    console.error("[consumer-bids-list] place_names", JSON.stringify({ error: errorMessage(err) }));
  }
  return out;
}

/** consumer-bids-list's body: the guest's bids, newest first, the numbers
 *  the send screen shows, and (MESITA-6543) the places Pick places lists
 *  and the names of the places on the bids. With the `bids` flag off
 *  (MESITA-8235) a guest who has bids still reads them, for their tickets,
 *  with no place to send one to; a guest who has none gets 404. */
export async function listGuestBids(admin: SupabaseClient, userId: string, nowMs = Date.now(), at: Coords | null = null): Promise<Response> {
  const on = await flagOn(admin, "bids");
  const { data, error } = await admin.from("wallet_bids").select(BID_COLUMNS).eq("consumer_id", userId)
    .order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`wallet_bids: ${error.message}`);
  const rows = (data ?? []) as unknown as BidRow[];
  if (!on && rows.length === 0) return json(NOT_AVAILABLE, 404);
  const rules = await readRules(admin);
  const [places, takers] = await Promise.all([
    bidPlaceLinks(admin, rows.map((r) => r.id)),
    on ? readBidPlaces(admin, userId, at, paymentsLivemode(), rules) : [],
  ]);
  const named = new Set<string>();
  for (const links of places.values()) links.forEach((l) => named.add(l.place_id));
  return json({
    ok: true,
    rules,
    places: takers,
    place_names: await readBidPlaceNames(admin, [...named]),
    bids: rows.map((b) => {
      const view = bidView(b, nowMs);
      const links = places.get(b.id) ?? [];
      return {
        ...view,
        place_ids: links.map((l) => l.place_id),
        // MESITA-7662: each place's answer, as the guest's screen words it.
        places: links.map((l) => ({ place_id: l.place_id, answer: guestPlaceAnswer(l, view.status), answered_at: l.answered_at })),
        accepted_place_id: b.accepted_place_id,
        show_profile: b.show_profile,
        // The guest's own read only (MESITA-6762): a place never sees it.
        card_pm_id: b.card_pm_id,
      };
    }),
  });
}
