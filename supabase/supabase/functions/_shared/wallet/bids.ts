// BIDS (MESITA-6542, Bids 1; Pato, 2026-12-09): a guest bids MX$200, MX$500
// or MX$1,000 (in the USA US$20, 50, 100, 200 or 500: the places' currency,
// MESITA-6773, bid-amounts.ts) for credits and sends it to the places they pick (pull only:
// places never push offers; at least two places, MESITA-6646). The bonus
// starts at 50% and falls 1 point every 2 minutes down to 20%, which it
// reaches as the bid ends at 1 hour (bid_config; MESITA-6777, MESITA-6953). A place
// accepts by hand; the first that accepts and whose charge succeeds gets the
// money; every other place reads "Taken by another place". What the guest
// paid is spendable at once and the bonus lands 1 hour after the charge
// (BID_BONUS_WAIT_SEC, MESITA-6760; a voucher's waits 3). Mesita's fee is 5% of what the guest
// pays (MESITA-6645), taken at the charge as Stripe's application fee
// (MESITA-6768): the place receives the price less the 5%, and pays
// Stripe's card fee on its own account (FEE_PAYER, fee.ts). Collection waits
// on money_config.collect_fee (fee.ts), and the place's pages follow it
// (MESITA-7595, placeBidSplit): off, no fee is shown and the place's share
// is the whole price; docs/bids/mesitas-fee.md.
//
// The doors: consumer-bid-send, consumer-bid-card, consumer-bid-cancel,
// consumer-bids-list, business-bid-list, business-bid-accept. Behind the `bids` flag.
// The money rules live in SQL (wallet_bid_* in 20270129150000_bids.sql) and
// the charge in bid-charge.ts. This file is the doors' bodies and the pure
// reads the screens show.
//
// MESITA-7035: the shapes and pure reads every screen shares are
// bid-view.ts's; the guest's doors bid-guest.ts's; business-bid-accept's
// body bid-accept.ts's. The place's list stays here (its guest-name read of
// consumers is pinned to this file by read-surface.test.ts), and so do the
// send screen's rules (readRules: web-landing's credit-terms.test.ts reads
// their fallback numbers from this file).

import { readActivityAccounts } from "../business/activity-accounts.ts";
import { readCustomerVisits } from "../business/customer-list.ts";
import { errorMessage } from "../core/errors.ts";
import { cleanHandle } from "../social/place-activity.ts";
import { isMonitorPeriod, type MonitorPeriod } from "../business/monitor-period.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { isUuid } from "../places/place-id.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readPlaceCreditTerms, readPlaceStandardOutstanding } from "./voucher-limit.ts";
import { readPlaces } from "../places/place-read.ts";
import { BID_BONUS_WAIT_SEC, MESITA_FEE_BPS_BID } from "./money.ts";
import { feeAtCharge, type FeeRow, saleSplit } from "./fee.ts";
import { readMoneyConfig } from "./money-config.ts";
import { BID_AMOUNTS_BY_CURRENCY, BID_DEFAULT_CURRENCY, bidBonusCents, type BidSize, bidsLeft } from "./bid-amounts.ts";
import { BID_COLUMNS, type BidAnswer, bidPlaceLinks, type BidRow, bidTimeline, bidView, NOT_AVAILABLE } from "./bid-view.ts";
import { TAKEN_LINE } from "./bid-accept.ts";

/** What a guest reads on every bid screen (Pato: "Every guest bid screen
 *  says so"): the bonus waits 3 hours (BID_BONUS_WAIT_SEC, MESITA-7662). */
export const BID_BONUS_WAIT_LINE = "The bonus lands 3 hours after a place accepts.";

/** bid_config's numbers when the row cannot be read. */
const RULES_FALLBACK = { small_bonus_bps: 3000, big_bonus_bps: 4000, life_min: 10, min_places: 2, max_places: 20 };

/** The two sizes of a currency with their fixed bonus (MESITA-7662): the
 *  Small Bid first, the Big Bid second. Pure. */
export function bidSizes(amounts: readonly number[], cfg: { small_bonus_bps: number; big_bonus_bps: number }): Array<{ key: BidSize; amount_cents: number; bonus_bps: number }> {
  return amounts.slice(0, 2).map((amount, i) => ({
    key: i === 0 ? "small" as const : "big" as const,
    amount_cents: amount,
    bonus_bps: i === 0 ? cfg.small_bonus_bps : cfg.big_bonus_bps,
  }));
}

/** A size's full credit, price plus bonus: what a place owes in food for
 *  one bid of it, and what its room must hold. Pure. */
export function bidSizeCreditCents(amountCents: number, bonusBps: number): number {
  return amountCents + bidBonusCents(amountCents, bonusBps);
}

/** How many Small and Big bids a room of `roomCents` still holds, in
 *  `currency` (MESITA-7662: bids share the room vouchers use). Pure. */
export function bidsLeftBySize(roomCents: number, currency: string, cfg: { small_bonus_bps: number; big_bonus_bps: number }): Record<BidSize, number> {
  const amounts = (BID_AMOUNTS_BY_CURRENCY as Record<string, readonly number[]>)[currency] ?? [];
  const out: Record<BidSize, number> = { small: 0, big: 0 };
  for (const s of bidSizes(amounts, cfg)) out[s.key] = bidsLeft(roomCents, bidSizeCreditCents(s.amount_cents, s.bonus_bps));
  return out;
}

/** The numbers a send screen shows before any bid exists. */
export async function readRules(admin: SupabaseClient) {
  const { data, error } = await admin.from("bid_config").select("small_bonus_bps, big_bonus_bps, life_min, min_places, max_places").maybeSingle();
  if (error) throw new Error(`bid_config: ${error.message}`);
  const cfg = (data ?? RULES_FALLBACK) as typeof RULES_FALLBACK;
  return {
    // An older phone reads only these two: the peso amounts.
    amounts_cents: [...BID_AMOUNTS_BY_CURRENCY[BID_DEFAULT_CURRENCY]],
    currency: BID_DEFAULT_CURRENCY,
    // MESITA-6773: the amounts in each currency bids are on in; a bid's
    // currency is its places'.
    amounts_by_currency: Object.fromEntries(Object.entries(BID_AMOUNTS_BY_CURRENCY).map(([c, list]) => [c, [...list]])),
    // MESITA-7662: the two sizes of each currency with their fixed bonus.
    sizes_by_currency: Object.fromEntries(Object.entries(BID_AMOUNTS_BY_CURRENCY).map(([c, list]) => [c, bidSizes(list, cfg)])),
    ...cfg,
    // What a phone built for the falling bonus reads (MESITA-7662): it
    // draws "from floor to start", so it shows the two fixed bonuses; the
    // fall is never applied, each bid carries its own numbers.
    start_bps: Math.max(cfg.small_bonus_bps, cfg.big_bonus_bps),
    floor_bps: Math.min(cfg.small_bonus_bps, cfg.big_bonus_bps),
    decay_bps_per_min: Math.max(1, Math.abs(cfg.big_bonus_bps - cfg.small_bonus_bps)),
    hold_min: Math.max(0, cfg.life_min - 1),
    bonus_after_sec: BID_BONUS_WAIT_SEC,
    bonus_wait_line: BID_BONUS_WAIT_LINE,
  };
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

// ── Who is bidding (MESITA-7776) ────────────────────────────────────────────

/** More of a guest who shows their profile on a live bid, for those who can
 *  accept it: their Instagram username when Social would show it, and what
 *  Activity › Customers counts of them at this place. `facts_private`: the
 *  guest's privacy is Private (or could not be read), so all three are null
 *  and nothing of them was looked up. Otherwise null is: no handle, or the
 *  figures' read failed. */
export type GuestFacts = { facts_private: boolean; instagram: string | null; visits: number | null; spent_cents: number | null };

const FACTS_PRIVATE: GuestFacts = { facts_private: true, instagram: null, visits: null, spent_cents: null };

/** How many live bidders one read looks up, oldest bid first; a place's live
 *  bids are a handful. */
export const BID_WHO_CAP = 20;

/** What Social would show of each guest, by id, in one read: whether their
 *  privacy is anything but Private, and their Instagram username. Both rules
 *  are SQL's alone, consumer_social_level and place_shown_handle (a Public
 *  adult with a saved, shared handle; docs/social/privacy-levels.md), read as
 *  computed columns of consumers: nothing here decides who is Private. A guest
 *  who is Private, or whose level did not come back, is not in the map; a
 *  failed read leaves it empty, so everyone reads as Private. */
async function guestShown(admin: SupabaseClient, ids: string[]): Promise<Map<string, { instagram: string | null }>> {
  const out = new Map<string, { instagram: string | null }>();
  if (ids.length === 0) return out;
  const { data, error } = await admin.from("consumers").select("id, consumer_social_level, place_shown_handle").in("id", ids);
  if (error) {
    console.error("[business-bid-list] guest_shown", JSON.stringify({ error: error.message }));
    return out;
  }
  for (const c of (data ?? []) as Array<{ id: string; consumer_social_level: string | null; place_shown_handle: string | null }>) {
    if (c.consumer_social_level !== "public" && c.consumer_social_level !== "instagram") continue;
    out.set(c.id, { instagram: cleanHandle(c.place_shown_handle) || null });
  }
  return out;
}

/** The facts of the guests in `ids`, in two reads however many they are: what
 *  Social shows of them, then the Customers figures at THIS place of those who
 *  are not Private. A Private guest's figures are never read. */
async function guestFacts(admin: SupabaseClient, placeId: string, livemode: boolean, ids: string[]): Promise<Map<string, GuestFacts>> {
  const out = new Map<string, GuestFacts>();
  if (ids.length === 0) return out;
  const shown = await guestShown(admin, ids);
  const visits = await readCustomerVisits(admin, placeId, livemode, ids.filter((id) => shown.has(id)));
  for (const id of ids) {
    const s = shown.get(id);
    const v = visits.get(id);
    out.set(id, s ? { facts_private: false, instagram: s.instagram, visits: v?.visits ?? null, spent_cents: v?.spent_cents ?? null } : FACTS_PRIVATE);
  }
  return out;
}

/** The guest of one bid as this caller reads them (MESITA-7776). Show my
 *  profile off, or a name that could not be read: "Private guest" and nothing
 *  else. On: the name and photo for every team member, as before; the facts
 *  only for a caller who can accept (the owner, an editor, Mesita staff), so a
 *  viewer's answer never carries a handle, a visit count or a spend. A guest
 *  whose privacy is Private carries `facts_private: true` and three nulls,
 *  whatever `facts` holds. Never the guest's age, sex, phone or email: none
 *  is read here. Pure. */
export function bidGuest(
  b: { show_profile: boolean | null; consumer_id: string | null },
  face: GuestFace | null | undefined,
  facts: GuestFacts | null | undefined,
  canAccept: boolean,
): GuestFace | (Extract<GuestFace, { private: false }> & GuestFacts) {
  if (b.show_profile !== true || !b.consumer_id || !face || face.private) return PRIVATE_GUEST;
  if (!canAccept || !facts) return face;
  if (facts.facts_private) return { ...face, ...FACTS_PRIVATE };
  return { ...face, facts_private: false, instagram: facts.instagram, visits: facts.visits, spent_cents: facts.spent_cents };
}

const PRIVATE_GUEST: GuestFace = { private: true, label: "Private guest" };

/** The place's room under its credit lines now: limit − outstanding. */
async function placeAvailableCents(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<{ available_cents: number; limit_cents: number } | null> {
  try {
    const [terms, outstanding] = await Promise.all([
      readPlaceCreditTerms(admin, placeId, livemode),
      readPlaceStandardOutstanding(admin, placeId, currency, livemode),
    ]);
    const limit = terms.limitCents ?? 0;
    return { available_cents: Math.max(0, Math.min(limit, limit - outstanding)), limit_cents: limit };
  } catch (err) {
    console.error("[business-bid-list] credit_room", JSON.stringify({ place_id: placeId, error: errorMessage(err) }));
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

/** The fee columns of the purchases this place won (MESITA-7595), by id. A
 *  failed read is an empty map: those bids then read the switch. */
async function readWonCharges(admin: SupabaseClient, purchaseIds: string[]): Promise<Map<string, FeeRow>> {
  const out = new Map<string, FeeRow>();
  if (purchaseIds.length === 0) return out;
  const { data, error } = await admin.from("wallet_purchases").select("id, application_fee_cents, fee_collected").in("id", purchaseIds);
  if (error) {
    console.error("[business-bid-list] won_charges", JSON.stringify({ error: error.message }));
    return out;
  }
  for (const r of (data ?? []) as Array<{ id: string } & FeeRow>) out.set(r.id, { application_fee_cents: r.application_fee_cents, fee_collected: r.fee_collected });
  return out;
}

/** How many history rows one business-bid-list read returns. */
const BID_HISTORY_PAGE = 50;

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

/** How one bid's price divides for the place, as it is (or will be)
 *  charged (MESITA-7595). A bid this place won reads its own charge: the
 *  fee stored on the purchase row when the row says the charge carried it
 *  (feeAtCharge), else none. A bid not yet won reads the switch now:
 *  Mesita's 5% with money_config.collect_fee on, nothing off. The two
 *  always add up to the price. Pure. */
export function placeBidSplit(
  amountCents: number,
  collectFee: boolean,
  charge?: FeeRow | null,
): { fee_cents: number; place_cents: number } {
  if (charge) {
    const fee = feeAtCharge(charge) ? Math.min(amountCents, Math.max(0, charge.application_fee_cents ?? 0)) : 0;
    return { fee_cents: fee, place_cents: amountCents - fee };
  }
  return collectFee ? saleSplit(amountCents, MESITA_FEE_BPS_BID) : { fee_cents: 0, place_cents: amountCents };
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
  /** The won purchase's fee columns (MESITA-7595): what its charge carried. */
  purchase_fee?: FeeRow | null;
  /** When the guest sent it (MESITA-6754: the period cuts on this). */
  created_at?: string;
};

/** Monitor › Bids' four numbers, from every bid ever sent to the place.
 *  Live now: live and not yet past expires_at. Accepted: won by this place,
 *  not refunded. You received: Σ of those prices less the fee each charge
 *  carried (placeBidSplit; MESITA-7595). Credit you gave:
 *  Σ price + bonus, of it the bonus. Ended: the rows History lists (status
 *  past live/accepting). Pure. */
export function placeBidStats(rows: PlaceBidStatRow[], placeId: string, nowMs: number, collectFee = false) {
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
    received += placeBidSplit(r.amount_cents, collectFee, r.purchase_fee).place_cents;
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
      .select("bid_id, wallet_bids!inner(status, expires_at, accepted_place_id, amount_cents, bonus_cents, created_at, livemode, wallet_purchases(status, application_fee_cents, fee_collected))")
      .eq("place_id", placeId).eq("wallet_bids.livemode", livemode)
      .order("bid_id").range(from, from + PAGE - 1);
    if (error) throw new Error(`wallet_bid_places: ${error.message}`);
    const rows = (data ?? []) as unknown as Array<{ wallet_bids: Omit<PlaceBidStatRow, "purchase_status" | "purchase_fee"> & { wallet_purchases: ({ status: string } & FeeRow) | null } }>;
    for (const r of rows) {
      const b = r.wallet_bids;
      out.push({
        status: b.status,
        expires_at: b.expires_at,
        accepted_place_id: b.accepted_place_id,
        amount_cents: b.amount_cents,
        bonus_cents: b.bonus_cents,
        purchase_status: b.wallet_purchases?.status ?? null,
        purchase_fee: b.wallet_purchases
          ? { application_fee_cents: b.wallet_purchases.application_fee_cents ?? null, fee_collected: b.wallet_purchases.fee_collected ?? null }
          : null,
        created_at: b.created_at,
      });
    }
    if (rows.length < PAGE) return out;
  }
}

/** business-bid-list's body. `live`: the bids this place can accept now
 *  (status Live as it reads them), oldest first. `scope: "full"` adds `history` (every
 *  ended bid, newest first, BID_HISTORY_PAGE at a time, `next` the cursor
 *  for the page after) and `stats` (the four numbers). With the `bids` flag
 *  off (MESITA-8235) `live` answers 404, and `full` keeps the past bids of a
 *  place that was sent one, with nothing live; 404 where none ever was. */
export async function listPlaceBids(
  admin: SupabaseClient,
  placeId: string,
  opts: { scope: "live" | "full"; before: BidCursor | null; since?: Date | null; canAccept?: boolean } = { scope: "full", before: null },
  nowMs = Date.now(),
): Promise<Response> {
  // MESITA-6771: whether this caller may press Accept (canEdit since
  // MESITA-6944, decided by the door). False, the apps grey Accept with VIEWER_REFUSED_LINE.
  const canAccept = opts.canAccept === true;
  const full = opts.scope === "full";
  const on = await flagOn(admin, "bids");
  if (!on && !full) return json(NOT_AVAILABLE, 404);
  const livemode = paymentsLivemode();
  const sentHere = () =>
    admin.from("wallet_bids").select(`${BID_COLUMNS}, wallet_bid_places!inner(place_id, answer)`)
      .eq("wallet_bid_places.place_id", placeId).eq("livemode", livemode);

  const liveQ = sentHere().in("status", ["live", "accepting"]).order("created_at", { ascending: false }).limit(100);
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
  // MESITA-7595: the one switch for Mesita's fee. Off (a failed read too),
  // the place's pages show no fee and the whole price as theirs.
  const { collect_fee: collectFee } = await readMoneyConfig(admin);
  const [liveRes, histRes, room, statRows] = await Promise.all([
    liveQ,
    historyQ ? historyQ.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(BID_HISTORY_PAGE) : null,
    placeAvailableCents(admin, placeId, currency, livemode),
    full ? readPlaceBidStatRows(admin, placeId, livemode) : null,
  ]);
  if (liveRes.error) throw new Error(`wallet_bids: ${liveRes.error.message}`);
  if (histRes?.error) throw new Error(`wallet_bids: ${histRes.error.message}`);
  if (!on && (statRows ?? []).length === 0) return json(NOT_AVAILABLE, 404);
  type SentRow = BidRow & { wallet_bid_places?: Array<{ place_id: string; answer: BidAnswer | null }> | null };
  const liveRows = (on ? liveRes.data ?? [] : []) as unknown as SentRow[];
  const histRows = (histRes?.data ?? []) as unknown as SentRow[];
  const all = [...liveRows, ...histRows];
  const ids = all.map((b) => b.id);
  /** This place's own answer to a bid (MESITA-7662). */
  const answerOf = (b: SentRow): BidAnswer | null => (b.wallet_bid_places ?? []).find((l) => l.place_id === placeId)?.answer ?? null;
  // MESITA-7662: the place's bids left, from its room and the two sizes.
  const rules = await readRules(admin);
  const left = bidsLeftBySize(room?.available_cents ?? 0, currency, rules);
  const [faces, counts, accounts, charges] = await Promise.all([
    guestFaces(admin, all),
    bidPlaceLinks(admin, ids),
    readActivityAccounts(admin, placeId, "bids", ids),
    readWonCharges(admin, all.filter((b) => b.accepted_place_id === placeId && b.purchase_id).map((b) => b.purchase_id as string)),
  ]);

  // MESITA-7776: who is bidding. Only the bids this place can still answer,
  // and only for a caller who can accept them; a viewer's read makes neither
  // look-up. The cap keeps the oldest bids, the ones on top of the list that
  // close soonest, and a row already past its time takes no slot.
  const open = liveRows.filter((b) => answerOf(b) === null);
  const openIds = new Set(open.map((b) => b.id));
  const asked = open.filter((b) => b.show_profile && b.consumer_id && faces.has(b.consumer_id) && bidView(b, nowMs, placeId).status === "live").reverse();
  const who = canAccept
    ? await guestFacts(admin, placeId, livemode, [...new Set(asked.map((b) => b.consumer_id as string))].slice(0, BID_WHO_CAP))
    : new Map<string, GuestFacts>();

  const shape = (b: SentRow) => {
    const view = bidView(b, nowMs, placeId);
    // MESITA-7595: what the place really gets. A bid it won reads its own
    // charge; any other reads the switch now (no fee while it is off).
    const won = b.accepted_place_id === placeId && b.purchase_id ? charges.get(b.purchase_id) ?? null : null;
    const split = placeBidSplit(b.amount_cents, collectFee, won);
    const placeCents = split.place_cents;
    return {
      ...view,
      place_cents: placeCents,
      // Mesita's fee as it is (or will be) charged: 5% with collect_fee
      // on, 0 off (MESITA-6768, MESITA-7595). The apps show it, never compute it.
      fee_cents: split.fee_cents,
      // The credit the place gives beyond the cash it gets (the Accept
      // window's red "You give away"): credit − place_cents.
      give_cents: view.credit_cents - placeCents,
      status_label: view.status === "taken" ? TAKEN_LINE : null,
      // Whether the place's room holds the full credit now; Accept decides.
      fits: room ? view.credit_cents <= room.available_cents : null,
      // MESITA-7662: this place's own answer, and how many bids of this
      // bid's size its room still holds once it accepts this one.
      your_answer: answerOf(b),
      bids_left_after: room ? Math.max(0, bidsLeft(room.available_cents, view.credit_cents) - 1) : 0,
      places_count: (counts.get(b.id) ?? []).length,
      timeline: bidTimeline(b, view),
      guest: bidGuest(b, b.consumer_id ? faces.get(b.consumer_id) : null, openIds.has(b.id) && b.consumer_id ? who.get(b.consumer_id) : null, canAccept),
      // MESITA-7160: the Partner account and the Stripe account it was sent on.
      account: accounts.of(b.id),
    };
  };
  // Oldest first (MESITA-6791): the bid closing soonest is on top. The read
  // itself stays newest first, so its limit never drops a fresh bid for rows
  // already past their time.
  // MESITA-7662: a bid this place answered (Not now, or a card refused at
  // its Accept) leaves its live list at once; it reads in History when it ends.
  const live = open.map(shape).filter((v) => v.status === "live").reverse();
  if (!full) return json({ ok: true, scope: "live", can_accept: canAccept, currency, place_credit: room, bids_left: left, life_min: rules.life_min, accounts: accounts.accounts, live });

  const last = histRows.length === BID_HISTORY_PAGE ? histRows[histRows.length - 1] : null;
  return json({
    ok: true,
    scope: "full",
    can_accept: canAccept,
    currency,
    place_credit: room,
    bids_left: left,
    life_min: rules.life_min,
    accounts: accounts.accounts,
    live,
    history: histRows.map(shape),
    next: last ? { created_at: last.created_at, id: last.id } : null,
    stats: placeBidStats(
      since ? (statRows ?? []).filter((r) => !r.created_at || Date.parse(r.created_at) >= since.getTime()) : (statRows ?? []),
      placeId,
      nowMs,
      collectFee,
    ),
  });
}
