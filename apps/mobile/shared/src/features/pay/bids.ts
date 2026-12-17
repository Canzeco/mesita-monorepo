// BIDS ON THE PHONE (MESITA-6543, Bids 2; the backend is MESITA-6542): a
// guest bids MX$200, MX$500 or MX$1,000 (US$20, 50, 100, 200 or 500 at
// places in dollars: the places' currency, one per bid, MESITA-6773) for
// credits to the places they pick;
// (at least two); the bonus starts at 50% and falls 1 point every 2 minutes to 20%,
// reached as the bid ends, 1 hour after it was sent (MESITA-6953); the first
// place to accept gets it; the bonus lands 1 hour after (MESITA-6760).
// Behind the `bids` flag: off, consumer-bids-list answers 404 not_available
// and the phone shows no Bid Credits tile and no Bids tab. Every number is
// the server's; the falling bonus between two reads is the server's own
// rule (bidBonusBps in _shared/wallet/bids.ts), mirrored only to tick.

import { z } from "zod";

import { BID_DEFAULT_CURRENCY, bidAmounts, bidBonusCents, bidCurrency } from "@/generated/shared/lib/bid-amounts";
import { callEdge, EdgeError } from "@/lib/edge";

/** Bid Credits' peso amounts, the fallback before the first read. */
const BID_AMOUNTS = bidAmounts(BID_DEFAULT_CURRENCY);

const rulesSchema = z.object({
  amounts_cents: z.array(z.number()).catch([...BID_AMOUNTS]),
  currency: z.string().catch(BID_DEFAULT_CURRENCY),
  /** MESITA-6773: the amounts in each currency bids are on in. */
  amounts_by_currency: z.record(z.string(), z.array(z.number())).catch({}),
  start_bps: z.number().catch(5000),
  floor_bps: z.number().catch(2000),
  decay_bps_per_min: z.number().catch(200),
  /** Minutes a bid stays at its floor before it ends: none (MESITA-6762). */
  hold_min: z.number().catch(0),
  /** A bid goes to at least this many places (MESITA-6646). */
  min_places: z.number().catch(2),
  max_places: z.number().catch(20),
  bonus_after_sec: z.number().catch(3600),
});
export type BidRules = z.infer<typeof rulesSchema>;

const STATUSES = ["live", "paid_bonus_pending", "completed", "expired", "cancelled", "failed", "refunded", "disputed"] as const;
export type BidStatus = (typeof STATUSES)[number];

/** A place won the bid and charged the card: its credit is out, or was, if
 *  the money went back or the bank disputes it (MESITA-6766). */
export function bidWon(status: BidStatus | null | undefined): boolean {
  return status === "paid_bonus_pending" || status === "completed" || status === "refunded" || status === "disputed";
}

/** The won bid's credit still stands: not refunded, not disputed. */
export function bidCredited(status: BidStatus | null | undefined): boolean {
  return status === "paid_bonus_pending" || status === "completed";
}

const bidSchema = z.object({
  id: z.string(),
  status: z.enum(STATUSES).nullish().catch(null),
  amount_cents: z.number(),
  currency: z.string().catch("mxn"),
  bonus_bps: z.number().catch(0),
  bonus_cents: z.number().catch(0),
  credit_cents: z.number().catch(0),
  floor_bps: z.number().catch(2000),
  decay_bps_per_min: z.number().catch(200),
  created_at: z.string(),
  expires_at: z.string(),
  seconds_left: z.number().catch(0),
  /** A place's Accept is running (MESITA-6770): the status stays live, the
   *  screen says so and hides Cancel and Change card. */
  accepting: z.boolean().catch(false),
  accepted_at: z.string().nullish().catch(null),
  bonus_available_at: z.string().nullish().catch(null),
  place_ids: z.array(z.string()).catch([]),
  accepted_place_id: z.string().nullish().catch(null),
  show_profile: z.boolean().catch(false),
  /** The saved card a place's Accept charges (MESITA-6762). */
  card_pm_id: z.string().nullish().catch(null),
});
export type Bid = z.infer<typeof bidSchema>;

const placeSchema = z.object({
  place_id: z.string(),
  name: z.string().nullish().catch(null),
  photo: z.string().nullish().catch(null),
  address: z.string().nullish().catch(null),
  lat: z.number().nullish().catch(null),
  lng: z.number().nullish().catch(null),
  distance_m: z.number().nullish().catch(null),
  saved: z.boolean().catch(false),
  /** MESITA-6773: the place's currency; a bid's places share one. */
  currency: z.string().catch(BID_DEFAULT_CURRENCY),
}).transform((p) => ({
  place_id: p.place_id,
  name: p.name ?? null,
  photo: p.photo ?? null,
  address: p.address ?? null,
  lat: p.lat ?? null,
  lng: p.lng ?? null,
  distance_m: p.distance_m ?? null,
  saved: p.saved,
  currency: p.currency.toLowerCase(),
}));
export type BidPlace = z.infer<typeof placeSchema>;

export type BidsRead = {
  rules: BidRules;
  places: BidPlace[];
  names: Record<string, { name: string | null; photo: string | null }>;
  bids: Bid[];
  /** When the answer came, the phone's clock: the ticking counts from here. */
  readAt: number;
};

/** The one read: the rules, the places that take a bid, and the guest's
 *  bids. null when the `bids` flag is off (404 not_available). */
export async function readBids(at: { lat: number; lng: number } | null, signal?: AbortSignal): Promise<BidsRead | null> {
  try {
    const answer = await callEdge(
      "consumer-bids-list",
      at ? { lat: Math.round(at.lat * 1000) / 1000, lng: Math.round(at.lng * 1000) / 1000 } : {},
      z.object({
        rules: rulesSchema.catch(rulesSchema.parse({})),
        places: z.array(placeSchema).catch([]),
        place_names: z.record(z.string(), z.object({ name: z.string().nullish().catch(null), photo: z.string().nullish().catch(null) }).transform((v) => ({ name: v.name ?? null, photo: v.photo ?? null }))).catch({}),
        bids: z.array(bidSchema).catch([]),
      }),
      { signal },
    );
    return { rules: answer.rules, places: answer.places, names: answer.place_names, bids: answer.bids, readAt: Date.now() };
  } catch (err) {
    if (err instanceof EdgeError && err.code === "not_available") return null;
    throw err;
  }
}

export const BIDS_KEY = ["bids"] as const;

/** Send the bid. `requestId` is one per bid: a retry carries the same. */
export function sendBid(input: { requestId: string; amountCents: number; currency: string; placeIds: string[]; cardId: string; showProfile: boolean }): Promise<Bid> {
  return callEdge(
    "consumer-bid-send",
    {
      request_id: input.requestId,
      amount_cents: input.amountCents,
      currency: input.currency,
      place_ids: input.placeIds,
      card_pm_id: input.cardId,
      show_profile: input.showProfile,
    },
    z.object({ bid: bidSchema }),
    { mutation: true },
  ).then((answer) => answer.bid);
}

/** The bank wants the guest to confirm the card before the bid goes out
 *  (MESITA-6760): what the bank's check needs, or null for any other error. */
export function cardActionOf(err: unknown): { clientSecret: string; publishableKey: string } | null {
  if (!(err instanceof EdgeError) || err.code !== "card_action_required") return null;
  const { client_secret: secret, publishable_key: key } = err.body;
  return typeof secret === "string" && typeof key === "string" ? { clientSecret: secret, publishableKey: key } : null;
}

/** Put another saved card on a live bid (MESITA-6762). The server has the
 *  card's bank approve it first; until then the bid keeps the card it has.
 *  `requestId` is one per change: a retry carries the same. */
export function changeBidCard(input: { requestId: string; bidId: string; cardId: string }): Promise<void> {
  return callEdge(
    "consumer-bid-card",
    { request_id: input.requestId, bid_id: input.bidId, card_pm_id: input.cardId },
    z.object({ ok: z.literal(true) }),
    { mutation: true },
  ).then(() => undefined);
}

/** The refusals Change card says in words (i18n keys). */
export const BID_CARD_REFUSAL: Record<string, string> = {
  card_not_found: "bids.refusal.card",
  card_declined: "bids.refusal.cardDeclined",
  card_action_required: "bids.refusal.cardCheck",
  not_available: "bids.refusal.notAvailable",
  not_live: "bids.card.notLive",
  not_found: "bids.card.notLive",
};

/** Take back a live bid. Never behind the flag. */
export function cancelBid(bidId: string): Promise<void> {
  return callEdge("consumer-bid-cancel", { bid_id: bidId }, z.object({ ok: z.literal(true) }), { mutation: true }).then(() => undefined);
}

/** Who wants bids (MESITA-7224): the Coming soon page asks the server whether
 *  this guest already pressed Tell me when it's ready, and saves the press. */
export const BID_INTEREST_KEY = ["bid-interest"] as const;
const interestSchema = z.object({ saved: z.boolean() });

export function readBidInterest(signal?: AbortSignal): Promise<boolean> {
  return callEdge("consumer-bid-interest-get", {}, interestSchema, { signal }).then((r) => r.saved);
}

export function saveBidInterest(): Promise<boolean> {
  return callEdge("consumer-bid-interest-save", {}, interestSchema, { mutation: true }).then((r) => r.saved);
}

/** What Cancel bid's refusal says (an i18n key): a bid a place is
 *  accepting right now says so (MESITA-6770). */
export function cancelRefusal(err: unknown): string {
  if (err instanceof EdgeError && err.code === "not_live" && err.body.status === "accepting") return "bids.refusal.accepting";
  return BID_REFUSAL[err instanceof EdgeError ? err.code : ""] ?? "bids.refusal.failed";
}

/** Send it again (MESITA-6770): an expired or failed bid's amount and
 *  places, for Send a bid. Places that no longer take bids drop out, and
 *  `dropped` counts them; a failed bid asks for another card. Pure. */
export type BidAgain = { bidId: string; amountCents: number; placeIds: string[]; dropped: number; newCard: boolean };

export function bidAgain(bid: Bid, read: Pick<BidsRead, "places" | "rules">): BidAgain | null {
  if (bid.status !== "expired" && bid.status !== "failed") return null;
  const listed = new Set(read.places.map((p) => p.place_id));
  const placeIds = bid.place_ids.filter((id) => listed.has(id)).slice(0, read.rules.max_places);
  return { bidId: bid.id, amountCents: bid.amount_cents, placeIds, dropped: bid.place_ids.length - placeIds.length, newCard: bid.status === "failed" };
}

/** The refusals Send a bid says in words (i18n keys). */
export const BID_REFUSAL: Record<string, string> = {
  live_bid: "bids.refusal.liveBid",
  place_unavailable: "bids.refusal.placeUnavailable",
  too_few_places: "bids.refusal.tooFew",
  card_not_found: "bids.refusal.card",
  card_declined: "bids.refusal.cardDeclined",
  card_action_required: "bids.refusal.cardCheck",
  paused: "bids.refusal.paused",
  not_available: "bids.refusal.notAvailable",
  not_live: "bids.refusal.notLive",
  mixed_currency: "bids.refusal.mixedCurrency",
  currency_mismatch: "bids.refusal.currencyMismatch",
};

/** The bid's currency (MESITA-6773): its picked places' (they share one),
 *  else the nearest place's, else the rules'. Pure. */
export function bidCurrencyFor(places: BidPlace[], picked: ReadonlySet<string>, rules: Pick<BidRules, "currency">): string {
  const first = places.find((p) => picked.has(p.place_id)) ?? places[0];
  return bidCurrency(first?.currency) ?? bidCurrency(rules.currency) ?? BID_DEFAULT_CURRENCY;
}

/** The amounts a guest may bid in `currency`: the server's list, else the
 *  shared table's (bid-amounts.ts). Pure. */
export function amountsFor(rules: Pick<BidRules, "amounts_by_currency" | "amounts_cents" | "currency">, currency: string): number[] {
  const server = rules.amounts_by_currency[currency];
  if (server && server.length > 0) return server;
  const table = bidAmounts(currency);
  if (table.length > 0) return [...table];
  return currency === rules.currency ? rules.amounts_cents : [];
}

/** The amount picked first: the middle of the list (MX$500, US$100). Pure. */
export function middleAmount(amounts: readonly number[]): number {
  return amounts[Math.floor(amounts.length / 2)] ?? 0;
}

/** The guest's bid that is still live, if any (one at a time). */
export function liveBid(bids: Bid[]): Bid | null {
  return bids.find((b) => b.status === "live") ?? null;
}

/** Seconds left on a live bid at `nowMs`, counted from the server's
 *  `seconds_left` at `readAt` (the phone's clock both times, so a phone
 *  whose clock is off still counts right). Not rounded. Pure. */
export function secondsLeftAt(b: Pick<Bid, "status" | "seconds_left">, readAt: number, nowMs: number): number {
  if (b.status !== "live") return 0;
  return Math.max(0, b.seconds_left - Math.max(0, nowMs - readAt) / 1000);
}

/** The falling bonus at `nowMs`, in basis points, so the screen ticks every
 *  second between two reads. The server's rule (bidBonusBps,
 *  _shared/wallet/bids.ts) falls `decay` a minute and never under `floor`,
 *  so the bonus is the server's read less what fell since, stopped at the
 *  floor. Counted from the read, never from the bid's end, which a hold at
 *  the floor would put later (bid_config.hold_min). A bid a place won keeps its
 *  won number. Display only: Accept fixes the bonus on the server. Pure. */
export function bonusBpsAt(b: Pick<Bid, "status" | "bonus_bps" | "floor_bps" | "decay_bps_per_min">, readAt: number, nowMs: number): number {
  if (b.status !== "live") return b.bonus_bps;
  const fallen = Math.floor((b.decay_bps_per_min * Math.max(0, nowMs - readAt)) / 60_000);
  return Math.min(b.bonus_bps, Math.max(b.floor_bps, b.bonus_bps - fallen));
}

/** The same fall without the rounding, for the live bid's three decimals
 *  (MESITA-6779). Display only, and never money. Pure. */
export function bonusBpsExact(b: Pick<Bid, "status" | "bonus_bps" | "floor_bps" | "decay_bps_per_min">, readAt: number, nowMs: number): number {
  if (b.status !== "live") return b.bonus_bps;
  const fallen = (b.decay_bps_per_min * Math.max(0, nowMs - readAt)) / 60_000;
  return Math.min(b.bonus_bps, Math.max(b.floor_bps, b.bonus_bps - fallen));
}

/** How far into its life the fall ends, 0 to 1: 1 while a bid ends at its
 *  floor, less once it holds there (bid_config.hold_min). Both charts bend
 *  there. Pure. */
export function fallShare(rules: Pick<BidRules, "start_bps" | "floor_bps" | "decay_bps_per_min" | "hold_min">): number {
  const fall = bidMinutes({ ...rules, hold_min: 0 });
  const whole = bidMinutes(rules);
  return whole > 0 ? Math.min(1, fall / whole) : 1;
}

/** The bonus at `bps` in whole pesos or whole dollars, rounded down: the
 *  server's own bidBonusCents, copied from bid-amounts.ts (MX$1,000 at
 *  70.42% is MX$704; US$50 at 41% is US$20). Pure. */
export function bonusCentsAt(amountCents: number, bps: number): number {
  return bidBonusCents(amountCents, bps);
}

/** "70.42%" from basis points. */
export function pctLabel(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

/** "38.000%": the live bid's percent, falling. */
export function pctExact(bps: number): string {
  return `${(bps / 100).toFixed(3)}%`;
}

/** "0.5%" or "1%": a rate to one decimal at most, so 50 bps is never "1%" (MESITA-7018). */
export function ratePct(bps: number): string {
  return `${Math.round(bps / 10) / 10}%`;
}

/** "50%" or "20%": a whole percent without decimals. */
export function wholePct(bps: number): string {
  return `${Math.round(bps / 100)}%`;
}

/** "12:05": minutes and seconds. */
export function clockLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** How many minutes a bid lives: the fall, (start − floor) / decay, then
 *  the hold at the floor. 60 + 0 = 60 by default (MESITA-6953). */
export function bidMinutes(rules: Pick<BidRules, "start_bps" | "floor_bps" | "decay_bps_per_min" | "hold_min">): number {
  const fall = rules.decay_bps_per_min > 0 ? (rules.start_bps - rules.floor_bps) / rules.decay_bps_per_min : 0;
  return Math.round(fall + Math.max(0, rules.hold_min));
}

/** Pick places' search: the places whose name or address holds the words. Pure. */
export function matchPlaces(places: BidPlace[], query: string): BidPlace[] {
  const q = query.trim().toLowerCase();
  if (!q) return places;
  return places.filter((p) => (p.name ?? "").toLowerCase().includes(q) || (p.address ?? "").toLowerCase().includes(q));
}
