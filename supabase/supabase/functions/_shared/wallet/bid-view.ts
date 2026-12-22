// BIDS (MESITA-6542): the shapes and pure reads every bid screen shares (the
// falling bonus, the place's share, a bid as a screen reads it, its
// timeline) and the two row reads under them. Split out of bids.ts
// (MESITA-7035); the doors' bodies are bid-guest.ts, bids.ts and bid-accept.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { BID_BONUS_WAIT_SEC, MESITA_FEE_BPS_BID } from "./money.ts";
import { saleSplit } from "./fee.ts";
import { bidTicketStatus, type TicketStatusKey } from "../tickets/catalog.ts";
import { bidBonusCents, bidSizeOf } from "./bid-amounts.ts";

// MESITA-6773: the amounts live per currency in bid-amounts.ts (one table,
// copied from packages/place-profile by `deno task sync-shared`).

/** A bid's bonus at `atMs`, in basis points: the SQL's
 *  wallet_bid_bonus_bps, mirrored for the screens. A fixed bid
 *  (MESITA-7662: start = floor, decay 0) answers the same number at every
 *  moment; a bid of the falling model answers where its fall is. Pure. */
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

/** What the place keeps of the price after Mesita's 5% (MESITA-6645, MESITA-7647),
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

export const BID_COLUMNS =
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
    /** MESITA-7662: Small or Big; null for a bid of the falling model. */
    size: b.decay_bps_per_min === 0 ? bidSizeOf(b.amount_cents, b.currency) : null,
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

export async function readBid(admin: SupabaseClient, bidId: string): Promise<BidRow | null> {
  const { data, error } = await admin.from("wallet_bids").select(BID_COLUMNS).eq("id", bidId).maybeSingle();
  if (error) throw new Error(`wallet_bids: ${error.message}`);
  return (data as BidRow | null) ?? null;
}

/** What a place did with a bid sent to it (wallet_bid_places.answer,
 *  MESITA-7662): nothing yet (null), Not now, an Accept the guest's bank
 *  refused, or the win. */
export type BidAnswer = "not_now" | "card_declined" | "accepted";

/** One place a bid was sent to. */
export type BidPlaceLink = { place_id: string; answer: BidAnswer | null; answered_at: string | null };

/** Every place each bid was sent to, with its answer. */
export async function bidPlaceLinks(admin: SupabaseClient, bidIds: string[]): Promise<Map<string, BidPlaceLink[]>> {
  const out = new Map<string, BidPlaceLink[]>();
  if (bidIds.length === 0) return out;
  // Paged to the end: up to 150 bids × max_places links can pass PostgREST's
  // 1,000-row cap, and a cut read would undercount the places.
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from("wallet_bid_places").select("bid_id, place_id, answer, answered_at").in("bid_id", bidIds)
      .order("bid_id").order("place_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`wallet_bid_places: ${error.message}`);
    const rows = (data ?? []) as Array<{ bid_id: string } & BidPlaceLink>;
    for (const r of rows) {
      out.set(r.bid_id, [...(out.get(r.bid_id) ?? []), { place_id: r.place_id, answer: r.answer ?? null, answered_at: r.answered_at ?? null }]);
    }
    if (rows.length < PAGE) return out;
  }
}

export async function bidPlaceIds(admin: SupabaseClient, bidIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const [bid, links] of await bidPlaceLinks(admin, bidIds)) out.set(bid, links.map((l) => l.place_id));
  return out;
}

/** A place on the guest's bid as their screen reads it (MESITA-7662):
 *  `waiting` while the bid is live and the place has not answered,
 *  `no_answer` once the bid is over and it never did. Pure. */
export function guestPlaceAnswer(link: BidPlaceLink, bidStatus: string | null): "waiting" | "no_answer" | BidAnswer {
  if (link.answer) return link.answer;
  return bidStatus === "live" ? "waiting" : "no_answer";
}

export const NOT_AVAILABLE = { ok: false, code: "not_available", error: "Bids are not available yet." };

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
