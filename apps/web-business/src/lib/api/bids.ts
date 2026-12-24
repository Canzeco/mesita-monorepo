"use server";

// Monitor › Bids: the live poll, the full page, Accept and Not now.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { MonitorPeriod } from "@/lib/monitor-period";
import type { RowAccount } from "@/lib/row-account";
import { word } from "@/i18n/word";

// ── Bids (MESITA-6544) ──────────────────────────────────────────────────
// Monitor › Bids over business-bid-list, business-bid-accept and
// business-bid-decline. A bid is a Small Bid or a Big Bid with a fixed bonus
// (MESITA-7662); a place answers Accept or Not now. Every
// figure is the server's (Decided: the client only formats). Behind the
// `bids` flag: off, both answer 404 not_available.

/** MESITA-7776: on a live bid, for a caller who can accept, a guest who shows
 *  their profile also carries `facts_private` (true: their privacy is Private,
 *  and the three below are null), `instagram` (their username, only when
 *  Social would show it), `visits` (bills they paid at this place) and
 *  `spent_cents` (their total here). Absent for a viewer, on an ended bid and
 *  from a server that does not say yet; null when there is none or the read
 *  failed. */
export type BidGuest =
  | { private: true; label: string }
  | { private: false; name: string; avatar_url: string | null; facts_private?: boolean; instagram?: string | null; visits?: number | null; spent_cents?: number | null };

export type BidStatus = "live" | "paid_bonus_pending" | "completed" | "expired" | "cancelled" | "failed" | "taken" | "refunded" | "disputed";

/** MESITA-7662: a bid is one of two sizes; null for a bid from before them. */
export type BidSize = "small" | "big";
/** What this place answered a bid; null while it has not. */
export type BidAnswer = "not_now" | "card_declined" | "accepted";
/** How many bids of each size the place can still take. */
export type BidsLeft = { small: number; big: number };

type BidTimelineStep = { key: "sent" | "accepted" | "bonus" | "ended"; at: string };

export type PlaceBid = {
  id: string;
  status: BidStatus | null;
  status_label: string | null;
  amount_cents: number;
  currency: string;
  bonus_bps: number;
  bonus_cents: number;
  credit_cents: number;
  place_cents: number;
  /** Mesita's 5%, taken at the charge (MESITA-6768; server's). Older servers lack it. */
  fee_cents?: number;
  /** credit − place_cents: the credit given beyond the cash (server's). */
  give_cents: number;
  /** MESITA-7662. Each is absent from a server that does not say yet. */
  size?: BidSize | null;
  your_answer?: BidAnswer | null;
  /** Bids of this size the place has left after accepting this one. */
  bids_left_after?: number | null;
  created_at: string;
  expires_at: string;
  seconds_left: number;
  accepted_at: string | null;
  bonus_available_at: string | null;
  fits: boolean | null;
  places_count: number;
  timeline: BidTimelineStep[];
  guest: BidGuest;
  /** The Commerce account and the Stripe account it was sent on (MESITA-7160). */
  account?: RowAccount | null;
};

type PlaceBidCredit = { available_cents: number; limit_cents: number } | null;

type PlaceBidStats = { live: number; sent: number; ended: number; accepted: number; received_cents: number; credit_cents: number; bonus_cents: number };

export type BidCursor = { created_at: string; id: string } | null;

/** scope "live": the menu badge and the 5 s poll; "full": the page. */
/** `currency`: the place's own, lower case (MESITA-6773): its bids, its
 *  credit room and its four numbers are in it; null from an older server. */
export type PlaceBidsLive = {
  currency: string | null;
  place_credit: PlaceBidCredit;
  live: PlaceBid[];
  /** MESITA-7662: the bids the place has left, and the minutes a bid stays
   *  open; null from a server that does not say yet. */
  bids_left: BidsLeft | null;
  life_min: number | null;
};
export type PlaceBids = PlaceBidsLive & {
  history: PlaceBid[];
  next: BidCursor;
  stats: PlaceBidStats;
  /** How many Commerce accounts the place has had (MESITA-7160). */
  accounts?: number;
  /** MESITA-6771: the server's answer for this caller (owner or staff); null
   *  from a server that does not say yet. */
  can_accept: boolean | null;
};

/** The two MESITA-7662 fields of the list, null when the server lacks them. */
function fixedBidFields(d: { bids_left?: unknown; life_min?: unknown }): { bids_left: BidsLeft | null; life_min: number | null } {
  const b = d.bids_left as { small?: unknown; big?: unknown } | null | undefined;
  return {
    bids_left: b && typeof b.small === "number" && typeof b.big === "number" ? { small: b.small, big: b.big } : null,
    life_min: typeof d.life_min === "number" && d.life_min > 0 ? d.life_min : null,
  };
}

export async function getLiveBids(placeId: string): Promise<Result<PlaceBidsLive>> {
  const r = await efInvoke<PlaceBidsLive>("business-bid-list", { place_id: placeId, scope: "live" });
  if (!r.ok) return fail(r);
  return { ok: true, data: { currency: typeof r.data.currency === "string" ? r.data.currency : null, place_credit: r.data.place_credit ?? null, live: r.data.live ?? [], ...fixedBidFields(r.data) } };
}

export async function getBids(placeId: string, before: BidCursor = null, period?: MonitorPeriod | null): Promise<Result<PlaceBids>> {
  const r = await efInvoke<PlaceBids>("business-bid-list", {
    place_id: placeId,
    scope: "full",
    ...(before ? { before } : {}),
    // MESITA-6754: History and the four numbers follow the period.
    ...(period ? { period } : {}),
  });
  if (!r.ok) return fail(r);
  const d = r.data;
  return {
    ok: true,
    data: {
      currency: typeof d.currency === "string" ? d.currency : null,
      place_credit: d.place_credit ?? null,
      live: d.live ?? [],
      ...fixedBidFields(d),
      history: d.history ?? [],
      next: d.next ?? null,
      accounts: d.accounts,
      can_accept: typeof d.can_accept === "boolean" ? d.can_accept : null,
      stats: d.stats ? { ...d.stats, ended: d.stats.ended ?? 0 } : { live: 0, sent: 0, ended: 0, accepted: 0, received_cents: 0, credit_cents: 0, bonus_cents: 0 },
    },
  };
}

/** What Accept answered. `unknown`: a 500 or no answer, so the money may or
 *  may not have moved; the screen reads the list again until it settles,
 *  never shows a failure it does not know. */
type AcceptAnswer =
  /** `won`: the answer carried the won bid; false (bid null) reads the list again. */
  | { outcome: "accepted"; won: boolean }
  | { outcome: "processing"; message: string }
  | { outcome: "refused"; status: number; code: string | null; message: string }
  | { outcome: "unknown" };

export async function acceptBid(placeId: string, bidId: string): Promise<AcceptAnswer> {
  const r = await efInvoke<{ status?: string; error?: string; bid?: unknown }>("business-bid-accept", { place_id: placeId, bid_id: bidId });
  if (r.ok) {
    // efInvoke reports every ok answer as 200: the EF's 202 is known by its body.
    if (r.data.status === "processing") return { outcome: "processing", message: r.data.error ?? word("bids.label.theGuestsPaymentIsStillGoing") };
    return { outcome: "accepted", won: !!r.data.bid };
  }
  if (r.status === 0 || (r.status >= 500 && r.status !== 503)) return { outcome: "unknown" };
  return { outcome: "refused", status: r.status, code: r.code, message: r.error };
}

/** What Not now answered (business-bid-decline, MESITA-7662). `gone`: a 404,
 *  the bid is no longer this place's to answer; `refused`: the server's own
 *  sentence (taken, expired, a viewer…); `failed`: no answer, nothing was
 *  written that a second press could double. */
type DeclineAnswer = { outcome: "declined" } | { outcome: "gone" } | { outcome: "refused"; message: string } | { outcome: "failed" };

export async function declineBid(placeId: string, bidId: string): Promise<DeclineAnswer> {
  const r = await efInvoke<{ ok?: boolean; status?: string }>("business-bid-decline", { place_id: placeId, bid_id: bidId });
  if (r.ok) return { outcome: "declined" };
  if (r.status === 404) return { outcome: "gone" };
  if (r.status === 0 || r.status >= 500) return { outcome: "failed" };
  return { outcome: "refused", message: r.error };
}
