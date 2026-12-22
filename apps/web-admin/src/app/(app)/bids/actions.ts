"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";

/** The tabs of Activity › Bids, as admin-bids-list names them. */
export type BidFilter = "all" | "waiting" | "accepted" | "ended" | "cancelled";

export type BidState = "waiting" | "accepting" | "accepted" | "ended" | "cancelled" | "failed";
export type BidAnswer = "accepted" | "not_now" | "card_declined" | "no_answer" | "waiting";

/** One place a bid went to, and what it answered. */
export type AdminBidPlace = {
  place_id: string;
  name: string;
  answer: BidAnswer;
  answered_at: string | null;
  /** Sent to its answer; null when it never answered. */
  seconds: number | null;
};

/** One bid as admin-bids-list returns it. */
export type AdminBid = {
  id: string;
  created_at: string;
  /** First name and last initial, or "Guest". */
  guest: string;
  /** Null for a bid from before the two sizes. */
  size: "small" | "big" | null;
  currency: string;
  amount_cents: number;
  bonus_bps: number;
  bonus_cents: number;
  /** What the place owes in food: the price plus the bonus. */
  credit_cents: number;
  places_count: number;
  state: BidState;
  accepted_by: string | null;
  /** Sent to accepted, or sent to its end; null while it waits. */
  seconds: number | null;
  seconds_left: number;
  /** Mesita's fee as the purchase stores it; null when no place accepted. */
  fee_cents: number | null;
  /** The charge carried the fee, so Mesita received it. */
  fee_collected: boolean;
  bonus_available_at: string | null;
  payment_intent: string | null;
  purchase_status: string | null;
  places: AdminBidPlace[];
};

export type BidCursor = { created_at: string; id: string };

/** The numbers the page's words use, from the server. */
export type BidRules = { life_min: number | null; bonus_after_sec: number; fee_bps: number };

export type BidPage = { bids: AdminBid[]; next: BidCursor | null; rules: BidRules | null };

/** Fifty bids, newest first. `before` is the `next` of the page before. */
export async function listBids(filter: BidFilter = "all", before: BidCursor | null = null): Promise<ActionResult<{ page: BidPage }>> {
  const r = await efInvoke<{ bids?: AdminBid[]; next?: BidCursor | null; rules?: BidRules }>("admin-bids-list", before ? { filter, before } : { filter });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, page: { bids: r.data.bids ?? [], next: r.data.next ?? null, rules: r.data.rules ?? null } };
}
