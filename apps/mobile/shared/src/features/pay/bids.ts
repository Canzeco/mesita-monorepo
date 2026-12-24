// BIDS ON THE PHONE (MESITA-6543; the fixed bid, MESITA-7662): a guest sends
// one bid, a Small Bid or a Big Bid (MX$200 or MX$2,000; US$10 or US$100 at
// places in dollars: the places' currency, one per bid, MESITA-6773), to the
// places they pick (at least two). Each size has one fixed bonus. The places
// have `life_min` minutes; each answers Accept or Not now; the first to
// accept gets it and only then is the card charged. The credits land at
// once, the bonus `bonus_after_sec` later. Nobody accepts: nothing is
// charged. Behind the `bids` flag: off, consumer-bids-list answers 404
// not_available and the phone shows no Bid choice in Buy Credits and no Bids tab.
// Every number is the server's; the phone only formats it and counts the
// seconds between two reads.

import { z } from "zod";

import { BID_DEFAULT_CURRENCY, bidAmounts, bidBonusCents, bidCurrency, bidSizeOf, type BidSize } from "@/generated/shared/lib/bid-amounts";
import { callEdge, EdgeError } from "@/lib/edge";

export type { BidSize };

const SIZES = ["small", "big"] as const;

const sizeSchema = z.object({ key: z.enum(SIZES), amount_cents: z.number(), bonus_bps: z.number() });

const rulesSchema = z.object({
  /** The two sizes in each currency bids are on in, each with its fixed
   *  bonus (MESITA-7662). An older server sends none: the sizes are then the
   *  shared table's amounts, their bonus unknown. */
  sizes_by_currency: z.record(z.string(), z.array(sizeSchema).catch([])).catch({}),
  /** Minutes the places have to accept. */
  life_min: z.number().catch(10),
  /** A bid goes to at least this many places (MESITA-6646). */
  min_places: z.number().catch(2),
  max_places: z.number().catch(20),
  /** Seconds between a place's Accept and the bonus. */
  bonus_after_sec: z.number().catch(10800),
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

/** What one place said to a bid: `waiting` while the bid is live and it has
 *  not answered, `no_answer` once the bid is over and it never did. */
const ANSWERS = ["waiting", "not_now", "card_declined", "accepted", "no_answer"] as const;
export type BidAnswer = (typeof ANSWERS)[number];

const bidSchema = z.object({
  id: z.string(),
  status: z.enum(STATUSES).nullish().catch(null),
  amount_cents: z.number(),
  currency: z.string().catch("mxn"),
  bonus_bps: z.number().catch(0),
  bonus_cents: z.number().catch(0),
  credit_cents: z.number().catch(0),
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
  /** Small or Big (MESITA-7662); null on a bid from before it, and absent
   *  from an older server. */
  size: z.enum(SIZES).nullish().catch(null),
  /** Each place's answer (MESITA-7662); absent from an older server, and
   *  `bidPlaces` then reads the places from `place_ids`. */
  places: z.array(z.object({ place_id: z.string(), answer: z.enum(ANSWERS).catch("waiting"), answered_at: z.string().nullish().catch(null) })).nullish().catch(null),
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
  /** How many more bids of each size the place takes now (MESITA-7662); 0
   *  cannot be picked for that size. Absent from an older server. */
  bids_left: z.object({ small: z.number().nullish().catch(null), big: z.number().nullish().catch(null) }).nullish().catch(null),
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
  bids_left: p.bids_left ? { small: p.bids_left.small ?? null, big: p.bids_left.big ?? null } : null,
}));
export type BidPlace = z.infer<typeof placeSchema>;

export type BidsRead = {
  rules: BidRules;
  places: BidPlace[];
  names: Record<string, { name: string | null; photo: string | null }>;
  bids: Bid[];
  /** When the answer came, the phone's clock: the countdown counts from here. */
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

/** What Cancel bid's refusal says (an i18n key): a bid a place is
 *  accepting right now says so (MESITA-6770). */
export function cancelRefusal(err: unknown): string {
  if (err instanceof EdgeError && err.code === "not_live" && err.body.status === "accepting") return "bids.refusal.accepting";
  return BID_REFUSAL[err instanceof EdgeError ? err.code : ""] ?? "bids.refusal.failed";
}

/** Send to more places (MESITA-6770, MESITA-7662): an expired or failed
 *  bid's size and places, for Send a bid. Places that no longer take bids,
 *  or have none left for that size, drop out, and `dropped` counts them; an
 *  expired bid opens Pick places at once (`more`), a failed one asks for
 *  another card. Pure. */
export type BidAgain = { bidId: string; size: BidSize; placeIds: string[]; dropped: number; more: boolean; newCard: boolean };

export function bidAgain(bid: Bid, read: { places: readonly BidPlace[]; rules: Pick<BidRules, "max_places"> }): BidAgain | null {
  if (bid.status !== "expired" && bid.status !== "failed") return null;
  const size = bidSizeKey(bid) ?? "small";
  const open = new Set(read.places.filter((p) => canPick(p, size)).map((p) => p.place_id));
  const placeIds = bid.place_ids.filter((id) => open.has(id)).slice(0, read.rules.max_places);
  return { bidId: bid.id, size, placeIds, dropped: bid.place_ids.length - placeIds.length, more: bid.status === "expired", newCard: bid.status === "failed" };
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
 *  else the nearest place's, else pesos. Pure. */
export function bidCurrencyFor(places: BidPlace[], picked: ReadonlySet<string>): string {
  const first = places.find((p) => picked.has(p.place_id)) ?? places[0];
  return bidCurrency(first?.currency) ?? BID_DEFAULT_CURRENCY;
}

/** One size a guest may send: what it costs and its fixed bonus (null when
 *  an older server did not say it; the screen then shows no bonus). */
export type BidOffer = { key: BidSize; amountCents: number; bonusBps: number | null };

/** The sizes a guest may send in `currency`, Small first: the server's, else
 *  the shared table's amounts (bid-amounts.ts) with the bonus unknown; none
 *  where bids are off. Pure. */
export function sizesFor(rules: Pick<BidRules, "sizes_by_currency">, currency: string): BidOffer[] {
  const server = rules.sizes_by_currency[currency] ?? [];
  if (server.length > 0) {
    return SIZES.flatMap((key) => {
      const s = server.find((x) => x.key === key);
      return s ? [{ key, amountCents: s.amount_cents, bonusBps: s.bonus_bps }] : [];
    });
  }
  return bidAmounts(currency).flatMap((cents) => {
    const key = bidSizeOf(cents, currency);
    return key ? [{ key, amountCents: cents, bonusBps: null }] : [];
  });
}

/** The size Send a bid shows: the one the guest picked while it is still on
 *  offer, else the first (the Small Bid). Pure. */
export function offerFor(sizes: readonly BidOffer[], picked: BidSize | null): BidOffer | null {
  return sizes.find((s) => s.key === picked) ?? sizes[0] ?? null;
}

/** The bonus of a size in whole pesos or whole dollars, rounded down: the
 *  server's own bidBonusCents (MX$200 at 50% is MX$100; MX$2,000 at 60% is
 *  MX$1,200). Null while the bonus is unknown. Pure. */
export function offerBonusCents(offer: BidOffer): number | null {
  return offer.bonusBps === null ? null : bidBonusCents(offer.amountCents, offer.bonusBps);
}

/** A bid's size: the server's, else the one its amount is in its currency;
 *  null for a bid from before the two sizes. Pure. */
export function bidSizeKey(bid: Pick<Bid, "size" | "amount_cents" | "currency">): BidSize | null {
  return bid.size ?? bidSizeOf(bid.amount_cents, bid.currency.toLowerCase());
}

/** A bid's bonus: the server's amount, else its own percent of its own
 *  amount (a live bid from a server that sends no amount yet). Pure. */
export function bidBonus(bid: Pick<Bid, "amount_cents" | "bonus_bps" | "bonus_cents">): number {
  return bid.bonus_cents > 0 ? bid.bonus_cents : bidBonusCents(bid.amount_cents, bid.bonus_bps);
}

/** Whether a place can be picked for a bid of `size`: it has bids left for
 *  it. A place that says nothing (an older server) can. Pure. */
export function canPick(place: Pick<BidPlace, "bids_left">, size: BidSize): boolean {
  const left = place.bids_left?.[size];
  return left === null || left === undefined || left > 0;
}

/** Whether a place takes a bid NOW (MESITA-7775): the bids read lists it
 *  (the `bids` flag, the place's switch, Stripe charging, a signed Commerce
 *  account, vouchers not off) and it has a bid of some size left. The place
 *  read's own `bids` is only the flag and the switch, so it never decides a
 *  Bid button: one drawn from it led to Send a bid without the place. Pure. */
export function takesBidNow(placeId: string, places: readonly Pick<BidPlace, "place_id" | "bids_left">[]): boolean {
  const place = places.find((p) => p.place_id === placeId);
  return place !== undefined && SIZES.some((size) => canPick(place, size));
}

/** The places Send a bid starts with when a place's Buy Credits page opened
 *  it (MESITA-7775): that place, where the read lists it as taking a bid
 *  now; none otherwise. Pure. */
export function seedPlaces(placeId: string | undefined, places: readonly Pick<BidPlace, "place_id">[]): string[] {
  return placeId && places.some((p) => p.place_id === placeId) ? [placeId] : [];
}

/** The size Send a bid starts on for that place: the first of `sizes` it has
 *  bids left for, so it is not dropped from the pick on arrival. null (the
 *  screen's own first size) with no such place or no size left. Pure. */
export function seedSize(placeId: string | undefined, places: readonly Pick<BidPlace, "place_id" | "bids_left">[], sizes: readonly Pick<BidOffer, "key">[]): BidSize | null {
  const place = placeId ? places.find((p) => p.place_id === placeId) : undefined;
  if (!place) return null;
  return sizes.find((s) => canPick(place, s.key))?.key ?? null;
}

/** The picked places that can still be picked once the size is `size`, and
 *  how many dropped out. Pure. */
export function keepPickable(picked: ReadonlySet<string>, places: readonly BidPlace[], size: BidSize): { kept: Set<string>; dropped: number } {
  const closed = new Set(places.filter((p) => !canPick(p, size)).map((p) => p.place_id));
  const kept = new Set([...picked].filter((id) => !closed.has(id)));
  return { kept, dropped: picked.size - kept.size };
}

/** Each place a bid went to with its answer: the server's list, else (an
 *  older server) every `place_ids` entry, waiting while the bid is live,
 *  then accepted for the winner and no answer for the rest. Pure. */
export function bidPlaces(bid: Pick<Bid, "status" | "places" | "place_ids" | "accepted_place_id">): { place_id: string; answer: BidAnswer }[] {
  if (bid.places && bid.places.length > 0) return bid.places.map((p) => ({ place_id: p.place_id, answer: p.answer }));
  return bid.place_ids.map((id) => ({ place_id: id, answer: bid.status === "live" ? "waiting" : id === bid.accepted_place_id ? "accepted" : "no_answer" }));
}

/** Every place said Not now, so the bid ended before its time. Pure. */
export function everyPlacePassed(bid: Pick<Bid, "status" | "places" | "place_ids" | "accepted_place_id">): boolean {
  const places = bidPlaces(bid);
  return places.length > 0 && places.every((p) => p.answer === "not_now");
}

/** Whole minutes from Send to Accept, at least 1; null when either time is
 *  missing. Pure. */
export function acceptedInMinutes(bid: Pick<Bid, "created_at" | "accepted_at">): number | null {
  const ms = bid.accepted_at ? Date.parse(bid.accepted_at) - Date.parse(bid.created_at) : NaN;
  return Number.isFinite(ms) ? Math.max(1, Math.round(ms / 60_000)) : null;
}

/** Whole hours between Accept and the bonus, for "in 3 hours". Pure. */
export function bonusHours(rules: Pick<BidRules, "bonus_after_sec">): number {
  return Math.max(1, Math.round(rules.bonus_after_sec / 3600));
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

/** "70.42%" from basis points. */
export function pctLabel(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}

/** "50%" or "60%": a whole percent without decimals. */
export function wholePct(bps: number): string {
  return `${Math.round(bps / 100)}%`;
}

/** "12:05": minutes and seconds. */
export function clockLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Pick places' search: the places whose name or address holds the words. Pure. */
export function matchPlaces(places: BidPlace[], query: string): BidPlace[] {
  const q = query.trim().toLowerCase();
  if (!q) return places;
  return places.filter((p) => (p.name ?? "").toLowerCase().includes(q) || (p.address ?? "").toLowerCase().includes(q));
}
