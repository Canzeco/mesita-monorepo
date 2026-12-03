// admin-web-get-bill-offer-stats' pure half (MESITA-5145): the Pay Bill
// offer's last 30 days from the rows the door reads. Tested by bill-offer-stats.test.ts.

export const DAY_MS = 24 * 60 * 60 * 1000;
/** The counts' window, and the follow-through's (spend after the bill). */
export const WINDOW_DAYS = 30;
/** A bill-offer purchase pays the bill it was bought at within this long
 *  (the bill's answer window is 15 minutes; a resent bill gets more). */
export const BILL_MATCH_MS = 2 * 60 * 60 * 1000;
/** The re-tier line: under half the leftovers spent, Pato reviews the box. */
export const REVIEW_BELOW_BPS = 5000;

export type OfferEvent = { event: string; created_at: string; payload: Record<string, unknown> | null };
export type OfferPurchase = {
  id: string;
  consumer_id: string | null;
  place_id: string;
  amount_cents: number;
  bonus_cents: number;
  paid_at: string | null;
};
export type PaidTab = { id: string; consumer_id: string | null; place_id: string; bill_cents: number | null; credit_cents: number; paid_at: string | null };
export type LedgerEntry = { consumer_id: string | null; place_id: string; kind: string; amount_cents: number; created_at: string };

export type BillOfferStats = {
  window_days: number;
  /** Distinct bills the box was shown on. */
  shown: number;
  /** Distinct bills where the guest tapped Not now. */
  not_now: number;
  /** Paid purchases bought from the box (wallet_purchases.origin = pay_bill). */
  bought: number;
  /** Net restaurant cost per bill-offer purchase: its bonus (at menu price)
   *  over the bill it paid, the average in basis points; null with none. */
  net_cost_bps: number | null;
  net_cost_n: number;
  /** Leftover follow-through: each bill-offer guest's place balance right
   *  after the bill against what they spend at that place in the next 30
   *  days (credit at a place is one shared pot, so this is the pot's spend).
   *  The average share in basis points over bills at least 30 days old;
   *  null until there is one. */
  follow_through_bps: number | null;
  follow_through_n: number;
  /** Under half the leftovers came back: Pato reviews the box and the tiers. */
  review: boolean;
  /** The oldest bill-offer purchase read (the page shows the share only once
   *  it is 30 days old), or null. */
  oldest_purchase_at: string | null;
};

const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);
const pairOf = (consumer: string | null, place: string) => `${consumer ?? ""}:${place}`;

/** The stats, pure. `purchases` are paid bill-offer leads of the last 60 days. */
export function billOfferStats(input: {
  nowMs: number;
  events: readonly OfferEvent[];
  purchases: readonly OfferPurchase[];
  tabs: readonly PaidTab[];
  entries: readonly LedgerEntry[];
}): BillOfferStats {
  const since = input.nowMs - WINDOW_DAYS * DAY_MS;
  const bills = (name: string) => {
    const ids = new Set<string>();
    for (const e of input.events) {
      if (e.event !== name || !(at(e.created_at) >= since)) continue;
      const id = e.payload?.bill_id;
      if (typeof id === "string" && id) ids.add(id);
    }
    return ids.size;
  };

  const bought = input.purchases.filter((p) => at(p.paid_at) >= since).length;

  // The bill each purchase paid: the guest's first paid tab at that place
  // after the purchase, with credit applied, within BILL_MATCH_MS.
  const used = new Set<string>();
  const matched: Array<{ p: OfferPurchase; tab: PaidTab }> = [];
  const sorted = [...input.purchases].sort((a, b) => at(a.paid_at) - at(b.paid_at));
  for (const p of sorted) {
    const paid = at(p.paid_at);
    if (!Number.isFinite(paid)) continue;
    const tab = input.tabs
      .filter((t) => !used.has(t.id) && t.consumer_id === p.consumer_id && t.place_id === p.place_id && t.credit_cents > 0)
      .filter((t) => at(t.paid_at) >= paid && at(t.paid_at) <= paid + BILL_MATCH_MS)
      .sort((a, b) => at(a.paid_at) - at(b.paid_at))[0];
    if (!tab) continue;
    used.add(tab.id);
    matched.push({ p, tab });
  }

  const costs = matched
    .filter(({ p, tab }) => at(p.paid_at) >= since && (tab.bill_cents ?? 0) > 0)
    .map(({ p, tab }) => (p.bonus_cents * 10000) / (tab.bill_cents as number));
  const net_cost_bps = costs.length ? Math.round(costs.reduce((s, x) => s + x, 0) / costs.length) : null;

  const byPair = new Map<string, LedgerEntry[]>();
  for (const e of input.entries) {
    const k = pairOf(e.consumer_id, e.place_id);
    const list = byPair.get(k) ?? [];
    list.push(e);
    byPair.set(k, list);
  }
  const shares: number[] = [];
  for (const { p, tab } of matched) {
    const billAt = at(tab.paid_at);
    if (billAt > input.nowMs - WINDOW_DAYS * DAY_MS) continue; // its 30 days are not over
    const ledger = byPair.get(pairOf(p.consumer_id, p.place_id)) ?? [];
    const left = ledger.filter((e) => at(e.created_at) <= billAt).reduce((s, e) => s + e.amount_cents, 0);
    if (left <= 0) continue;
    const spent = -ledger
      .filter((e) => e.kind === "spend" && at(e.created_at) > billAt && at(e.created_at) <= billAt + WINDOW_DAYS * DAY_MS)
      .reduce((s, e) => s + e.amount_cents, 0);
    shares.push(Math.min(Math.max(spent, 0), left) / left);
  }
  const follow_through_bps = shares.length ? Math.round((shares.reduce((s, x) => s + x, 0) / shares.length) * 10000) : null;

  const oldest = sorted.find((p) => Number.isFinite(at(p.paid_at)))?.paid_at ?? null;
  return {
    window_days: WINDOW_DAYS,
    shown: bills("pay_bill_offer_shown"),
    not_now: bills("pay_bill_offer_dismissed"),
    bought,
    net_cost_bps,
    net_cost_n: costs.length,
    follow_through_bps,
    follow_through_n: shares.length,
    review: follow_through_bps !== null && follow_through_bps < REVIEW_BELOW_BPS,
    oldest_purchase_at: oldest,
  };
}
