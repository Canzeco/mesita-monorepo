// admin-bids-list · Admin › Activity › Bids (MESITA-7662): every bid, newest
// first, 50 a page, with each place's answer and the money of the one that
// won. Read-only, service role, in the mode payments run in. The `bids` flag
// does not gate it: staff read bids while bids are off.
//
// The shaping is pure (adminBidRow and what it calls). Mesita's fee is the
// purchase row's own application_fee_cents, never worked out here.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { type BidSize, bidSizeOf } from "../wallet/bid-amounts.ts";
import { bidBonusBps, bidBonusCents } from "../wallet/bid-view.ts";
import { BID_BONUS_WAIT_SEC, MESITA_FEE_BPS_BID } from "../wallet/money.ts";
import { readPlaceNames } from "./place-names.ts";

const PAGE = 50;
// `.in()` travels in the GET query string; look ids up in slices.
const LOOKUP_CHUNK = 100;
const LINKS_PAGE = 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const BID_LIST_FILTERS = ["all", "waiting", "accepted", "ended", "cancelled"] as const;
export type BidListFilter = (typeof BID_LIST_FILTERS)[number];
export type BidListCursor = { created_at: string; id: string };
export type BidListRequest = { filter: BidListFilter; before: BidListCursor | null };

/** The request body as a filter and a cursor, or the reason it is refused.
 *  Both reach a PostgREST `or` string, so only a known word, a timestamp and
 *  a uuid pass. Pure. */
export function readBidListRequest(body: unknown): BidListRequest | { error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  let filter: BidListFilter = "all";
  if (b.filter !== undefined && b.filter !== null) {
    if (typeof b.filter !== "string" || !(BID_LIST_FILTERS as readonly string[]).includes(b.filter)) {
      return { error: `filter must be one of ${BID_LIST_FILTERS.join(", ")}` };
    }
    filter = b.filter as BidListFilter;
  }
  let before: BidListCursor | null = null;
  if (b.before !== undefined && b.before !== null) {
    const c = b.before as Record<string, unknown>;
    if (
      typeof c !== "object" || typeof c.created_at !== "string" || Number.isNaN(Date.parse(c.created_at)) ||
      !/^[0-9T:.+\-Z ]+$/.test(c.created_at) || typeof c.id !== "string" || !UUID.test(c.id)
    ) return { error: "before must be { created_at, id }" };
    before = { created_at: c.created_at, id: c.id };
  }
  return { filter, before };
}

/** The won bid's money as wallet_purchases stores it. */
export type AdminBidPurchase = {
  status: string;
  application_fee_cents: number | null;
  fee_collected: string | null;
  stripe_payment_intent_id: string | null;
};

/** A wallet_bids row as this list reads it. */
export type AdminBidRow = {
  id: string;
  consumer_id: string | null;
  currency: string;
  amount_cents: number;
  start_bps: number;
  floor_bps: number;
  decay_bps_per_min: number;
  expires_at: string;
  status: string;
  accepted_place_id: string | null;
  accepted_at: string | null;
  accepted_bonus_bps: number | null;
  bonus_cents: number | null;
  ended_at: string | null;
  created_at: string;
  wallet_purchases?: AdminBidPurchase | null;
};

/** A wallet_bid_places row. */
export type AdminBidLink = { bid_id: string; place_id: string; answer: string | null; answered_at: string | null };

export type AdminBidState = "waiting" | "accepting" | "accepted" | "ended" | "cancelled" | "failed";
export type AdminBidAnswer = "accepted" | "not_now" | "card_declined" | "no_answer" | "waiting";

const BID_SELECT =
  "id, consumer_id, currency, amount_cents, start_bps, floor_bps, decay_bps_per_min, expires_at, status, accepted_place_id, accepted_at, accepted_bonus_bps, bonus_cents, ended_at, created_at, wallet_purchases(status, application_fee_cents, fee_collected, stripe_payment_intent_id)";

/** Where a bid stands. A live bid past its time reads ended before the
 *  minute cron writes it; `ended` is a bid no place accepted. Pure. */
export function adminBidState(b: Pick<AdminBidRow, "status" | "expires_at">, nowMs: number): AdminBidState {
  switch (b.status) {
    case "live": {
      const until = Date.parse(b.expires_at);
      return Number.isFinite(until) && until <= nowMs ? "ended" : "waiting";
    }
    case "accepting":
      return "accepting";
    case "accepted":
      return "accepted";
    case "cancelled":
      return "cancelled";
    case "failed":
      return "failed";
    default:
      return "ended";
  }
}

/** Whole seconds from `from` to `to`, never negative; null when either is no
 *  time. Pure. */
export function secondsBetween(from: string | null | undefined, to: string | null | undefined): number | null {
  const a = from ? Date.parse(from) : NaN;
  const b = to ? Date.parse(to) : NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((b - a) / 1000));
}

/** How long the bid took: sent to accepted, or sent to its end. Null while
 *  it waits. Pure. */
export function adminBidSeconds(b: AdminBidRow, state: AdminBidState): number | null {
  if (state === "waiting" || state === "accepting") return null;
  if (state === "accepted") return secondsBetween(b.created_at, b.accepted_at);
  if (state === "ended") return secondsBetween(b.created_at, b.ended_at ?? b.expires_at);
  return secondsBetween(b.created_at, b.ended_at);
}

/** Mesita's fee on a bid: the amount the purchase row stores, and whether
 *  the charge carried it. No fee before a place accepted, and none is ever
 *  worked out from the price. Pure. */
export function adminBidFee(state: AdminBidState, purchase: AdminBidPurchase | null | undefined): { fee_cents: number | null; fee_collected: boolean } {
  if (state !== "accepted" || !purchase || purchase.application_fee_cents == null) return { fee_cents: null, fee_collected: false };
  return { fee_cents: purchase.application_fee_cents, fee_collected: purchase.fee_collected === "application_fee" };
}

/** One place's answer to a bid. A place with nothing stored is still
 *  waiting while the bid is, and never answered once it is over; the winner
 *  of a bid from before answers were stored reads accepted. Pure. */
export function adminBidPlaceAnswer(b: AdminBidRow, link: AdminBidLink, state: AdminBidState): { answer: AdminBidAnswer; answered_at: string | null; seconds: number | null } {
  const open = state === "waiting" || state === "accepting";
  let answer: AdminBidAnswer;
  let at = link.answered_at;
  if (link.answer === "accepted" || link.answer === "not_now" || link.answer === "card_declined") answer = link.answer;
  else if (state === "accepted" && b.accepted_place_id === link.place_id) {
    answer = "accepted";
    at = at ?? b.accepted_at;
  } else answer = open ? "waiting" : "no_answer";
  return { answer, answered_at: at, seconds: answer === "waiting" || answer === "no_answer" ? null : secondsBetween(b.created_at, at) };
}

/** "Diego R.", or "Guest" for a guest with no name or a closed account. Pure. */
export function adminBidGuest(c: { first_name: string | null; last_name: string | null } | null | undefined): string {
  const first = (c?.first_name ?? "").trim();
  if (!first) return "Guest";
  const last = (c?.last_name ?? "").trim();
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

/** One bid as the admin table reads it. Pure. */
export function adminBidRow(
  b: AdminBidRow,
  links: readonly AdminBidLink[],
  nowMs: number,
  nameOf: (placeId: string) => string,
  guest: string,
) {
  const state = adminBidState(b, nowMs);
  // The won numbers once a place accepted; before that the bonus the bid
  // carries (start_bps on a fixed bid, whose decay is 0).
  const won = b.accepted_bonus_bps !== null && (state === "accepting" || state === "accepted");
  const bps = won ? (b.accepted_bonus_bps as number) : bidBonusBps(b, nowMs);
  const bonus = won && b.bonus_cents !== null ? b.bonus_cents : bidBonusCents(b.amount_cents, bps);
  const purchase = b.wallet_purchases ?? null;
  const acceptedMs = b.accepted_at ? Date.parse(b.accepted_at) : NaN;
  return {
    id: b.id,
    created_at: b.created_at,
    guest,
    size: bidSizeOf(b.amount_cents, b.currency) as BidSize | null,
    currency: b.currency,
    amount_cents: b.amount_cents,
    bonus_bps: bps,
    bonus_cents: bonus,
    credit_cents: b.amount_cents + bonus,
    places_count: links.length,
    state,
    accepted_by: state === "accepted" && b.accepted_place_id ? nameOf(b.accepted_place_id) : null,
    seconds: adminBidSeconds(b, state),
    seconds_left: state === "waiting" ? Math.max(0, Math.floor((Date.parse(b.expires_at) - nowMs) / 1000)) : 0,
    ...adminBidFee(state, purchase),
    bonus_available_at: state === "accepted" && Number.isFinite(acceptedMs) ? new Date(acceptedMs + BID_BONUS_WAIT_SEC * 1000).toISOString() : null,
    payment_intent: purchase?.stripe_payment_intent_id ?? null,
    purchase_status: purchase?.status ?? null,
    places: links.map((l) => ({ place_id: l.place_id, name: nameOf(l.place_id), ...adminBidPlaceAnswer(b, l, state) })),
  };
}

export type AdminBid = ReturnType<typeof adminBidRow>;

/** Every place each bid went to, with its answer. Paged to the end: 50 bids
 *  at max_places each can pass PostgREST's 1,000-row cap. */
async function readLinks(admin: SupabaseClient, bidIds: string[]): Promise<Map<string, AdminBidLink[]>> {
  const out = new Map<string, AdminBidLink[]>();
  if (bidIds.length === 0) return out;
  for (let from = 0; ; from += LINKS_PAGE) {
    const { data, error } = await admin.from("wallet_bid_places").select("bid_id, place_id, answer, answered_at").in("bid_id", bidIds)
      .order("bid_id").order("place_id").range(from, from + LINKS_PAGE - 1);
    if (error) throw new Error(`wallet_bid_places: ${error.message}`);
    const rows = (data ?? []) as AdminBidLink[];
    for (const r of rows) {
      const list = out.get(r.bid_id);
      if (list) list.push(r);
      else out.set(r.bid_id, [r]);
    }
    if (rows.length < LINKS_PAGE) return out;
  }
}

/** First name and last initial of each guest who sent a bid. Staff read it
 *  whatever the guest chose to show the places. */
async function readGuests(admin: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < ids.length; i += LOOKUP_CHUNK) {
    const { data, error } = await admin.from("consumers").select("id, first_name, last_name").in("id", ids.slice(i, i + LOOKUP_CHUNK));
    if (error) throw new Error(`consumers: ${error.message}`);
    for (const c of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) out.set(c.id, adminBidGuest(c));
  }
  return out;
}

/** How long a place has to answer, in minutes (bid_config.life_min); null
 *  when it cannot be read, and the page then names no number. */
async function readLifeMin(admin: SupabaseClient): Promise<number | null> {
  const { data, error } = await admin.from("bid_config").select("life_min").maybeSingle();
  if (error) {
    console.error("[admin-bids-list] bid_config", error.message);
    return null;
  }
  const n = (data as { life_min?: unknown } | null)?.life_min;
  return typeof n === "number" && n > 0 ? n : null;
}

/** Bids for the admin table, newest first, PAGE a page. */
export async function listAdminBids(admin: SupabaseClient, req: BidListRequest, nowMs = Date.now()): Promise<Response> {
  try {
    const now = `"${new Date(nowMs).toISOString()}"`;
    let query = admin.from("wallet_bids").select(BID_SELECT).eq("livemode", paymentsLivemode());
    // The same lines adminBidState draws, so a tab holds what its chip says.
    if (req.filter === "waiting") query = query.or(`status.eq.accepting,and(status.eq.live,expires_at.gt.${now})`);
    else if (req.filter === "accepted") query = query.eq("status", "accepted");
    else if (req.filter === "ended") query = query.or(`status.eq.expired,and(status.eq.live,expires_at.lte.${now})`);
    else if (req.filter === "cancelled") query = query.eq("status", "cancelled");
    // The order is (created_at desc, id asc): a key, so a bid sent while the
    // operator reads is never skipped or shown twice.
    if (req.before) {
      const at = `"${req.before.created_at}"`;
      query = query.or(`created_at.lt.${at},and(created_at.eq.${at},id.gt."${req.before.id}")`);
    }
    const { data, error } = await query.order("created_at", { ascending: false }).order("id").limit(PAGE + 1);
    if (error) throw new Error(`wallet_bids: ${error.message}`);
    const all = (data ?? []) as unknown as AdminBidRow[];
    const rows = all.slice(0, PAGE);
    const last = rows[rows.length - 1];

    const links = await readLinks(admin, rows.map((r) => r.id));
    const placeIds = [...new Set([...links.values()].flat().map((l) => l.place_id).concat(rows.map((r) => r.accepted_place_id).filter((v): v is string => !!v)))];
    const [names, guests, lifeMin] = await Promise.all([
      readPlaceNames(admin, "admin-bids-list", placeIds),
      readGuests(admin, [...new Set(rows.map((r) => r.consumer_id).filter((v): v is string => !!v))]),
      readLifeMin(admin),
    ]);
    const nameOf = (id: string) => names.get(id) ?? "Unnamed place";

    return json({
      ok: true,
      bids: rows.map((b) => adminBidRow(b, links.get(b.id) ?? [], nowMs, nameOf, (b.consumer_id ? guests.get(b.consumer_id) : null) ?? "Guest")),
      next: all.length > PAGE && last ? { created_at: last.created_at, id: last.id } : null,
      // The numbers the page's words use, so none is typed in a screen.
      rules: { life_min: lifeMin, bonus_after_sec: BID_BONUS_WAIT_SEC, fee_bps: MESITA_FEE_BPS_BID },
    });
  } catch (err) {
    console.error("[admin-bids-list]", errorMessage(err));
    return json({ ok: false, error: "Couldn't read the bids" }, 500);
  }
}
