import type { MonitorPeriod } from "../monitor/period";
import { accountCount, rowAccount } from "../monitor/row-account";
import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { z } from "zod";

import { useSession } from "@/features/auth";
import { moneyLabel } from "@/generated/shared/lib/money";
import { ticketStatus, type StatusColor } from "@/generated/shared/lib/ticket-catalog";
import { callBusiness, EdgeError } from "@/lib/edge";

// BIDS ON THE PHONE (MESITA-6544; the web's lib/api/bids.ts
// getLiveBids, getBids, acceptBid, declineBid and lib/bids.ts). A bid is a
// Small Bid or a Big Bid with a fixed bonus (MESITA-7662); a place answers
// Accept or Not now. Every figure is the
// server's (business-bid-list: place_cents, give_cents, credit_cents…); the
// phone only formats. Behind the `bids` flag: off, the list answers 404
// not_available and this reads null.

const STATUSES = ["live", "paid_bonus_pending", "completed", "expired", "cancelled", "failed", "taken", "refunded", "disputed"] as const;
type PlaceBidStatus = (typeof STATUSES)[number];

// MESITA-7776: on a live bid, for someone who can accept, a guest who shows
// their profile also carries `facts_private` (true: their privacy is Private
// and the rest is null), `instagram` (their username, only when Social
// would show it), `visits` (bills they paid at this place) and `spent_cents`
// (their total here). null for a viewer, on an ended bid, from a server that
// does not say yet, or when there is none.
const guest = z.union([
  z.object({ private: z.literal(true), label: z.string().catch("Private guest") }),
  z.object({
    private: z.literal(false),
    name: z.string(),
    avatar_url: z.string().nullish().catch(null).transform((v) => v ?? null),
    facts_private: z.boolean().nullish().catch(null).transform((v) => v ?? null),
    instagram: z.string().nullish().catch(null).transform((v) => v || null),
    visits: z.number().nullish().catch(null).transform((v) => v ?? null),
    spent_cents: z.number().nullish().catch(null).transform((v) => v ?? null),
  }),
]).catch({ private: true as const, label: "Private guest" });
type BidGuest = z.infer<typeof guest>;

const step = z.object({ key: z.enum(["sent", "accepted", "bonus", "ended"]), at: z.string() });

const bid = z.object({
  id: z.string(),
  status: z.enum(STATUSES).nullish().catch(null).transform((v) => v ?? null),
  amount_cents: z.number(),
  currency: z.string().catch("mxn"),
  bonus_bps: z.number().catch(0),
  /** MESITA-7662: the bid's size (null for one from before the sizes), what
   *  this place answered, and the bids of this size it has left after
   *  accepting this one. Each is null from a server that does not say yet. */
  size: z.enum(["small", "big"]).nullish().catch(null).transform((v) => v ?? null),
  your_answer: z.enum(["not_now", "card_declined", "accepted"]).nullish().catch(null).transform((v) => v ?? null),
  bids_left_after: z.number().nullish().catch(null).transform((v) => v ?? null),
  bonus_cents: z.number().catch(0),
  credit_cents: z.number().catch(0),
  place_cents: z.number().catch(0),
  /** MESITA-6768, MESITA-7595: Mesita's fee as it is charged (server's): 0 while collect_fee is off. */
  fee_cents: z.number().nullish().catch(null),
  give_cents: z.number().catch(0),
  created_at: z.string(),
  expires_at: z.string(),
  seconds_left: z.number().catch(0),
  accepted_at: z.string().nullish().catch(null),
  bonus_available_at: z.string().nullish().catch(null),
  fits: z.boolean().nullish().catch(null).transform((v) => v ?? null),
  places_count: z.number().catch(0),
  timeline: z.array(step).catch([]),
  guest,
  /** The Commerce account and the Stripe account it was sent on (MESITA-7160). */
  account: rowAccount,
});
export type PlaceBid = z.infer<typeof bid>;

const credit = z.object({ available_cents: z.number(), limit_cents: z.number() }).nullish().catch(null).transform((v) => v ?? null);
const cursor = z.object({ created_at: z.string(), id: z.string() }).nullish().catch(null).transform((v) => v ?? null);
export type BidCursor = z.infer<typeof cursor>;
const stats = z.object({
  live: z.number().catch(0),
  sent: z.number().catch(0),
  ended: z.number().catch(0),
  accepted: z.number().catch(0),
  received_cents: z.number().catch(0),
  credit_cents: z.number().catch(0),
  bonus_cents: z.number().catch(0),
});

// MESITA-6773: the place's own currency (its bids, its credit room, its four
// numbers); null from an older server.
const liveRead = z.object({
  currency: z.string().nullish().catch(null).transform((v) => v ?? null),
  place_credit: credit,
  live: z.array(bid).catch([]),
  /** MESITA-7662: the bids the place has left of each size, and the minutes
   *  a bid stays open; null from a server that does not say yet. */
  bids_left: z.object({ small: z.number(), big: z.number() }).nullish().catch(null).transform((v) => v ?? null),
  life_min: z.number().positive().nullish().catch(null).transform((v) => v ?? null),
});
const fullRead = liveRead.extend({
  history: z.array(bid).catch([]),
  next: cursor,
  accounts: accountCount,
  stats: stats.catch({ live: 0, sent: 0, ended: 0, accepted: 0, received_cents: 0, credit_cents: 0, bonus_cents: 0 }),
});
type PlaceBidsLive = z.infer<typeof liveRead> & { readAt: number };
type PlaceBids = z.infer<typeof fullRead> & { readAt: number };

/** The light read (scope "live"): the menu badge and the 5 s poll. null:
 *  Bids are off (404 not_available). */
async function readLiveBids(placeId: string, signal?: AbortSignal): Promise<PlaceBidsLive | null> {
  try {
    const r = await callBusiness("business-bid-list", { place_id: placeId, scope: "live" }, liveRead, { signal });
    return { ...r, readAt: Date.now() };
  } catch (err) {
    if (err instanceof EdgeError && err.code === "not_available") return null;
    throw err;
  }
}

/** The page's read: the four numbers and History, 50 at a time. */
export async function readPlaceBids(placeId: string, before: BidCursor = null, signal?: AbortSignal, period?: MonitorPeriod | null): Promise<PlaceBids | null> {
  try {
    const r = await callBusiness(
      "business-bid-list",
      // MESITA-6754: History and the four numbers follow the period.
      { place_id: placeId, scope: "full", ...(before ? { before } : {}), ...(period ? { period } : {}) },
      fullRead,
      { signal },
    );
    return { ...r, readAt: Date.now() };
  } catch (err) {
    if (err instanceof EdgeError && err.code === "not_available") return null;
    throw err;
  }
}

/** What Accept answered (the web's AcceptAnswer). `unknown`: a 500 or no
 *  answer, so the money may or may not have moved: no failure is shown and
 *  the list reads until the bid settles. */
type AcceptAnswer =
  | { outcome: "accepted" }
  | { outcome: "processing"; message: string }
  | { outcome: "refused"; status: number; message: string }
  | { outcome: "unknown" };

export async function acceptPlaceBid(placeId: string, bidId: string): Promise<AcceptAnswer> {
  try {
    const r = await callBusiness(
      "business-bid-accept",
      { place_id: placeId, bid_id: bidId },
      z.object({ status: z.string().nullish().catch(null), error: z.string().nullish().catch(null) }).passthrough(),
      { mutation: true },
    );
    if (r.status === "processing") return { outcome: "processing", message: r.error ?? "The guest's payment is still going through." };
    return { outcome: "accepted" };
  } catch (err) {
    if (err instanceof EdgeError && err.kind === "refusal" && err.status !== null && err.status < 500) {
      return { outcome: "refused", status: err.status, message: err.message };
    }
    if (err instanceof EdgeError && err.status === 503) return { outcome: "refused", status: 503, message: err.message };
    return { outcome: "unknown" };
  }
}

/** What Not now answered (business-bid-decline, MESITA-7662; the web's
 *  DeclineAnswer). `gone`: a 404, the bid is no longer this place's to
 *  answer; `refused`: the server's own sentence; `failed`: no answer. */
type DeclineAnswer = { outcome: "declined" } | { outcome: "gone" } | { outcome: "refused"; message: string } | { outcome: "failed" };

export async function declinePlaceBid(placeId: string, bidId: string): Promise<DeclineAnswer> {
  try {
    await callBusiness("business-bid-decline", { place_id: placeId, bid_id: bidId }, z.object({}).passthrough(), { mutation: true });
    return { outcome: "declined" };
  } catch (err) {
    if (err instanceof EdgeError && err.status === 404) return { outcome: "gone" };
    if (err instanceof EdgeError && err.kind === "refusal" && err.status !== null && err.status < 500) return { outcome: "refused", message: err.message };
    return { outcome: "failed" };
  }
}

/** The react-query keys (never a quoted business-* that is not a door). */
export const bidsKeys = {
  full: (guestId: string | null, placeId: string) => ["business", "bids", guestId, placeId] as const,
  live: (guestId: string | null, placeId: string) => ["business", "bids", "live", guestId, placeId] as const,
};

/** Whether the app is in front. */
function useForeground(): boolean {
  const [active, setActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setActive(s === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

/** The live bids, read every `intervalMs` while asked, the app is in front
 *  and (`focused`) the screen is open; none while `paused` (an Accept is
 *  out). react-query never starts a read while one is in flight. */
export function useLiveBids(placeId: string | null, opts: { enabled: boolean; intervalMs: number; paused?: boolean; needFocus?: boolean }) {
  const { guestId } = useSession();
  const focused = useIsFocused();
  const foreground = useForeground();
  const on = opts.enabled && placeId !== null && guestId !== null;
  const running = on && foreground && !opts.paused && (!opts.needFocus || focused);
  return useQuery({
    queryKey: bidsKeys.live(guestId, placeId ?? ""),
    queryFn: ({ signal }) => readLiveBids(placeId as string, signal),
    enabled: on,
    refetchInterval: (q) => (running && q.state.data !== null ? opts.intervalMs : false),
    refetchIntervalInBackground: false,
  });
}

/** A bid's status box: the catalog's word and colour; a live bid whose time
 *  ran out on the screen reads Expired before the server says so. */
export function bidBox(status: PlaceBidStatus | null, secondsLeft: number | null = null): { label: string; tone: StatusColor } | null {
  if (!status) return null;
  const key = status === "live" && secondsLeft !== null && secondsLeft <= 0 ? "expired" : status;
  const s = ticketStatus("bid", key);
  return s ? { label: s.label, tone: s.color } : null;
}

/** Seconds left now, counted from the server's `seconds_left` at `readAt`. */
export function secondsLeftNow(b: Pick<PlaceBid, "status" | "seconds_left">, readAt: number, nowMs: number): number {
  if (b.status !== "live") return 0;
  return Math.max(0, b.seconds_left - Math.max(0, nowMs - readAt) / 1000);
}

/** The bonus lands this many hours after Accept (the server's
 *  BID_BONUS_WAIT_SEC; business-bid-list carries no wait of its own). */
export const BID_BONUS_HOURS = 3;

/** "50%" from basis points: a fixed bonus is a whole percent (MESITA-7662).
 *  A bid from the falling model keeps its decimals, "35.21%". */
export function pctLabel(bps: number): string {
  return bps % 100 === 0 ? `${bps / 100}%` : `${(bps / 100).toFixed(2)}%`;
}

/** "MX$1,234.50": a bid's amount in its own currency (the web's bidMoney). */
export function bidMoney(cents: number, currency: string): string {
  return moneyLabel(cents, currency.toUpperCase());
}

/** "12:05": minutes and seconds left. */
export function clockLabel(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;
}

/** The catalog key of a bid's size name: "Small Bid", "Big Bid", or "Bid"
 *  for one from before the sizes. */
export function sizeKey(size: PlaceBid["size"]): "bids.sizeSmall" | "bids.sizeBig" | "bids.sizeNone" {
  return size === "small" ? "bids.sizeSmall" : size === "big" ? "bids.sizeBig" : "bids.sizeNone";
}

/** The catalog key of what this place answered, or null when it did not. */
export function answerKey(answer: PlaceBid["your_answer"]): "bids.saidNotNow" | "bids.cardDeclined" | "bids.stepAccepted" | null {
  return answer === "not_now" ? "bids.saidNotNow" : answer === "card_declined" ? "bids.cardDeclined" : answer === "accepted" ? "bids.stepAccepted" : null;
}

export function guestName(g: BidGuest): string {
  return g.private ? g.label : g.name;
}

export function guestFirst(g: BidGuest): string {
  return g.private ? g.label : (g.name.split(" ")[0] ?? g.name);
}

/** The list answers no timezone (the web's BID_TIMEZONE): Mexico City's,
 *  for every place in pesos; a place in dollars reads its times there too. */
export const BID_TIMEZONE = "America/Mexico_City";
export const BIDS_PAGE_POLL_MS = 5_000;
export const BIDS_BADGE_POLL_MS = 30_000;
