"use server";

// Payments' reads outside Prices (MESITA-3918, on Payments since
// MESITA-6873): the voucher catalog (admin-voucher-prices-get), the Pay Bill
// offer stats, voucher sales and one sale's ticket. The one write here is the
// preview order, through admin-cashback-defaults-save; prices, bonuses and
// Mesita's fee save on Prices (pricing-actions.ts, admin-pricing-save).

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { ticketStatus, voucherTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import {
  readDefaults,
  readPriceConfig,
  readPriceLimits,
  type CashbackDefaults,
  type VoucherPriceConfig,
  type VoucherPriceLimits,
  type VoucherSize,
} from "./package-rules";

export type VoucherPriceRow = {
  key: string;
  kind: "open" | "earned";
  bonus_bps: number;
  /** When the paid part is spendable; 0 = at once. */
  available_after_sec: number;
  /** When the bonus lands (MESITA-5145: 3 hours); absent from an older build. */
  bonus_after_sec?: number;
  on_sale: boolean;
  prices: Record<string, { price_cents: number; credit_cents: number }>;
};

export type CurrencyRow = { code: string; country: string; small: number; big: number; selling: boolean };

export type { CashbackDefaults } from "./package-rules";

/** MESITA-5409: Mesita's voucher fee today and the range new credit lines disclose. */
export type FeeRange = { min_bps: number; max_bps: number; fee_bps: number };

export type VoucherPrices = {
  currencies: string[];
  fee_bps: number;
  /** Null from an Edge Function before MESITA-5409: the card stays read-only. */
  fee_range: FeeRange | null;
  vouchers: VoucherPriceRow[];
  currency_list: CurrencyRow[];
  unsupported: { region: string; why: string }[];
  /** Null when the server couldn't read them. */
  cashback_defaults: CashbackDefaults | null;
  /** MESITA-5158: the Prepay preview's order; null when the server sent
   *  none (an older build), so the card stays read-only. */
  preview_order: string[] | null;
  /** MESITA-5586: the stored base per currency and the four stored
   *  multipliers; null when the server sent none (an older build, or the
   *  read failed), so the prices card stays read-only. */
  price_config: VoucherPriceConfig | null;
  /** MESITA-5634: the stored prices' stamp, sent back with a price save so a
   *  page never saves over prices it has not shown; null when the server sent
   *  none (an older build, or the read failed). */
  price_stamp: string | null;
  /** MESITA-5586: the save's ranges and Stripe's cap; null from an older build. */
  price_limits: VoucherPriceLimits | null;
  /** MESITA-6016: the stored bonuses' stamp and the stored fee's, sent back
   *  with a save of each so a page never saves over numbers it has not shown;
   *  null when the server sent none (an older build, or the read failed). */
  package_stamp: string | null;
  fee_stamp: string | null;
};

/** What a save says when the page read no stamp (a load from before the
 *  server sent one): it cannot prove it shows the stored numbers (MESITA-6016). */

/** A non-empty string stamp, else null. */
const stampOf = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** The four voucher keys, the preview order's only members (MESITA-5158). */
const PREVIEW_KEYS = ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_5000"];
/** A permutation of the four keys, else null. */
function previewOrderOf(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length !== PREVIEW_KEYS.length) return null;
  if (!v.every((k) => typeof k === "string" && PREVIEW_KEYS.includes(k))) return null;
  return new Set(v).size === PREVIEW_KEYS.length ? (v as string[]) : null;
}

export async function getVoucherPrices(): Promise<ActionResult<VoucherPrices>> {
  const r = await efInvoke<VoucherPrices>("admin-voucher-prices-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, currencies: r.data.currencies ?? [], fee_bps: r.data.fee_bps ?? 0, fee_range: r.data.fee_range ?? null, vouchers: r.data.vouchers ?? [], currency_list: r.data.currency_list ?? [], unsupported: r.data.unsupported ?? [], cashback_defaults: readDefaults(r.data.cashback_defaults), preview_order: previewOrderOf(r.data.preview_order), price_config: readPriceConfig(r.data.price_config), price_stamp: stampOf(r.data.price_stamp), price_limits: readPriceLimits(r.data.price_limits), package_stamp: stampOf(r.data.package_stamp), fee_stamp: stampOf(r.data.fee_stamp) };
}

/** MESITA-5145: the Pay Bill offer's last 30 days (admin-bill-offer-stats-get).
 *  "Shown" counts distinct bills; "bought" counts paid purchases with
 *  origin pay_bill; "dismissed" counts Not now taps. */
export type BillOfferStats = {
  window_days: number;
  shown: number;
  bought: number;
  dismissed: number;
  /** 0..1: bonus at menu price over the bill it paid, averaged per purchase. */
  net_cost_share: number | null;
  /** 0..1: leftover spent within 30 days, over leftover after the bill. */
  leftover_share: number | null;
  /** Fewer than half the leftovers came back: Pato reviews the box and tiers. */
  review: boolean;
  oldest_purchase_at: string | null;
  /** A read hit its ceiling: every count is a floor, not exact. */
  capped: boolean;
};

export async function getBillOfferStats(): Promise<ActionResult<{ stats: BillOfferStats }>> {
  // The door answers { ok, stats: { window_days, shown, not_now, bought,
  // net_cost_bps, net_cost_n, follow_through_bps, follow_through_n, review,
  // oldest_purchase_at } }: shares in basis points, never money.
  const r = await efInvoke<{ stats?: Record<string, unknown>; capped?: boolean }>("admin-bill-offer-stats-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  const d = r.data?.stats ?? {};
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const share = (v: unknown, n: unknown) =>
    typeof v === "number" && Number.isFinite(v) && num(n) > 0 ? v / 10000 : null;
  return {
    ok: true,
    stats: {
      window_days: num(d.window_days) || 30,
      shown: num(d.shown),
      bought: num(d.bought),
      dismissed: num(d.not_now),
      net_cost_share: share(d.net_cost_bps, d.net_cost_n),
      leftover_share: share(d.follow_through_bps, d.follow_through_n),
      review: d.review === true,
      oldest_purchase_at: typeof d.oldest_purchase_at === "string" ? d.oldest_purchase_at : null,
      capped: r.data?.capped === true,
    },
  };
}

/** What the package card says when its save is refused as stale (MESITA-6016). */

/** MESITA-5158: saves the Prepay preview's order alone (the rates stay as
 *  saved). The answer must carry the order just sent: an Edge Function from
 *  before MESITA-5158 ignores the key and answers ok, which would read
 *  "Saved" with nothing stored. */
export async function savePreviewOrder(order: string[]): Promise<ActionResult<{ preview_order: string[] }>> {
  const r = await efInvoke<{ cashback_defaults: { preview_order?: unknown } }>("admin-cashback-defaults-save", { preview_order: order });
  if (!r.ok) return { ok: false, error: r.error };
  const saved = previewOrderOf(r.data.cashback_defaults?.preview_order);
  if (!saved || saved.join() !== order.join()) {
    return { ok: false, error: "Not saved: the server is still updating. Try again in a few minutes." };
  }
  return { ok: true, preview_order: saved };
}

/** What the prices card says when its save is refused as stale (MESITA-5634). */

/** What the fee card says when its save is refused as stale (MESITA-6016). */

// ── Voucher sales by week, and the dispute alert (MESITA-5138) ─────────────

export type { VoucherSize };
export type SizeTotal = { count: number; amount_cents: number; bonus_cents: number };

export type VoucherSalesPlaceRow = { place_id: string; place_name: string; currency: string } & Record<VoucherSize, SizeTotal>;
export type VoucherSalesWeek = {
  week_start: string;
  currency: string;
  total: Record<VoucherSize, SizeTotal>;
  places: VoucherSalesPlaceRow[];
};
export type VoucherDispute = {
  id: string;
  place_id: string;
  place_name: string;
  voucher: string;
  size: VoucherSize;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  status: string;
  /** The purchase's one status, a voucher key of the ticket status catalog
   *  (MESITA-5582). Null only for a stored status the catalog does not know. */
  ticket_status: string | null;
  /** How much of the price went back to the card; less than `amount_cents`
   *  on a part refund (MESITA-5643). 0 from a server that does not send it. */
  refunded_cents: number;
  dispute_status: string;
  disputed_at: string;
  paid_at: string | null;
};
/** One sold voucher on the sales card, a ticket to open (MESITA-5603). */
export type VoucherPurchaseRow = {
  id: string;
  place_name: string;
  size: VoucherSize;
  amount_cents: number;
  bonus_cents: number;
  currency: string;
  paid_at: string;
};
type VoucherSales = { /** The read hit its ceiling: every count is a floor. */ capped: boolean; window_weeks: number; weeks: VoucherSalesWeek[]; disputes: VoucherDispute[]; purchases: VoucherPurchaseRow[] };

/** A voucher purchase's ticket as Mesita staff see it (MESITA-5603): the
 *  owner's Activity breakdown, built by the same server code, plus Stripe's
 *  processing fee and Mesita's net, which the owner never sees. A null
 *  amount is unknown ("not recorded"), never zero. */
export type VoucherTicket = {
  id: string;
  place_name: string;
  size: VoucherSize | null;
  currency: string;
  ticket_status: string | null;
  paid_at: string | null;
  refunded_cents: number;
  paid_cents: number;
  place_share_cents: number | null;
  mesita_share_cents: number | null;
  credits_now_cents: number;
  bonus_cents: number;
  bonus_available_at: string | null;
  credit_line_cents: number;
  payment_method: string;
  stripe_fee_cents: number | null;
  stripe_fee_currency: string | null;
  stripe_fee_payer: "account" | "application" | null;
  mesita_net_cents: number | null;
  /** MESITA-5888: Mesita's fee Stripe gave back with a refund; the server's
   *  net already leaves it out. 0 when none came back. */
  mesita_fee_refunded_cents: number;
  mesita_fee_at_charge: boolean;
};

const EMPTY_TOTAL: SizeTotal = { count: 0, amount_cents: 0, bonus_cents: 0 };
function sizeTotal(v: unknown): SizeTotal {
  if (!v || typeof v !== "object") return EMPTY_TOTAL;
  const r = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return { count: n(r.count), amount_cents: n(r.amount_cents), bonus_cents: n(r.bonus_cents) };
}
function totalsOf(v: unknown): Record<VoucherSize, SizeTotal> {
  const r = (v ?? {}) as Record<string, unknown>;
  return { welcome: sizeTotal(r.welcome), small: sizeTotal(r.small), medium: sizeTotal(r.medium), big: sizeTotal(r.big) };
}

/** A disputed purchase's catalog status. The server's `ticket_status` when it
 *  is a voucher key of the catalog; a server that has not sent one yet is read
 *  through the catalog's own mapper, so the word never comes from here. */
function voucherCatalogStatus(p: Record<string, unknown>, nowMs: number): string | null {
  if (typeof p.ticket_status === "string" && ticketStatus("voucher", p.ticket_status)) return p.ticket_status;
  return voucherTicketStatus(
    {
      status: String(p.status ?? ""),
      dispute_status: typeof p.dispute_status === "string" ? p.dispute_status : null,
      paid_at: typeof p.paid_at === "string" ? p.paid_at : null,
    },
    nowMs,
  );
}

/** Admin › Offers' voucher sales by week, per place and in total, plus the
 *  dispute/chargeback alert — admin-voucher-sales-get. Nothing here
 *  writes; the dispute is written by Stripe through connect-events.ts. */
export async function getVoucherSales(): Promise<ActionResult<VoucherSales>> {
  const r = await efInvoke<Record<string, unknown>>("admin-voucher-sales-get", {});
  if (!r.ok) return { ok: false, error: r.error };
  const d = r.data;
  const nowMs = Date.now();
  const weeks = (Array.isArray(d.weeks) ? d.weeks : []).map((w: Record<string, unknown>) => ({
    week_start: String(w.week_start ?? ""),
    currency: String(w.currency ?? "mxn").toUpperCase(),
    total: totalsOf(w.total),
    places: (Array.isArray(w.places) ? w.places : []).map((p: Record<string, unknown>) => ({
      place_id: String(p.place_id ?? ""),
      place_name: String(p.place_name ?? p.place_id ?? ""),
      currency: String(p.currency ?? w.currency ?? "mxn").toUpperCase(),
      ...totalsOf(p),
    })),
  }));
  const disputes = (Array.isArray(d.disputes) ? d.disputes : []).map((p: Record<string, unknown>) => ({
    id: String(p.id ?? ""),
    place_id: String(p.place_id ?? ""),
    place_name: String(p.place_name ?? p.place_id ?? ""),
    voucher: String(p.voucher ?? ""),
    size: (["welcome", "small", "medium", "big"].includes(String(p.size)) ? p.size : "small") as VoucherSize,
    amount_cents: typeof p.amount_cents === "number" ? p.amount_cents : 0,
    bonus_cents: typeof p.bonus_cents === "number" ? p.bonus_cents : 0,
    currency: String(p.currency ?? "mxn").toUpperCase(),
    status: String(p.status ?? ""),
    ticket_status: voucherCatalogStatus(p, nowMs),
    refunded_cents: typeof p.refunded_cents === "number" ? p.refunded_cents : 0,
    dispute_status: String(p.dispute_status ?? ""),
    disputed_at: String(p.disputed_at ?? ""),
    paid_at: typeof p.paid_at === "string" ? p.paid_at : null,
  }));
  const purchases = (Array.isArray(d.purchases) ? d.purchases : []).map((p: Record<string, unknown>) => ({
    id: String(p.id ?? ""),
    place_name: String(p.place_name ?? p.place_id ?? ""),
    size: sizeOf(p.size) ?? "small",
    amount_cents: typeof p.amount_cents === "number" ? p.amount_cents : 0,
    bonus_cents: typeof p.bonus_cents === "number" ? p.bonus_cents : 0,
    currency: String(p.currency ?? "mxn").toUpperCase(),
    paid_at: String(p.paid_at ?? ""),
  }));
  return { ok: true, capped: d.capped === true, window_weeks: typeof d.window_weeks === "number" ? d.window_weeks : 12, weeks, disputes, purchases };
}

function sizeOf(v: unknown): VoucherSize | null {
  return v === "welcome" || v === "small" || v === "medium" || v === "big" ? v : null;
}
/** A whole number of cents, or null: an amount the server did not send is
 *  unknown, never zero. */
function centsOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** One voucher purchase's ticket: admin-voucher-sales-get with its id. The
 *  server stores Stripe's fee the first time a paid purchase without one is
 *  opened; nothing else is written. */
export async function getVoucherTicket(purchaseId: string): Promise<ActionResult<{ ticket: VoucherTicket }>> {
  const r = await efInvoke<{ ticket?: Record<string, unknown> }>("admin-voucher-sales-get", { purchase_id: purchaseId });
  if (!r.ok) return { ok: false, error: r.error };
  const t = r.data.ticket;
  if (!t || typeof t !== "object") return { ok: false, error: "The server sent no ticket" };
  const b = (t.breakdown ?? {}) as Record<string, unknown>;
  const a = (t.admin ?? {}) as Record<string, unknown>;
  const paid = centsOrNull(b.paid_cents);
  if (paid === null) return { ok: false, error: "The server sent no breakdown" };
  return {
    ok: true,
    ticket: {
      id: String(t.id ?? purchaseId),
      place_name: String(t.place_name ?? t.place_id ?? ""),
      size: sizeOf(t.size),
      currency: String(t.currency ?? "mxn").toUpperCase(),
      ticket_status: typeof t.ticket_status === "string" && ticketStatus("voucher", t.ticket_status) ? t.ticket_status : null,
      paid_at: typeof t.paid_at === "string" ? t.paid_at : null,
      refunded_cents: centsOrNull(t.refunded_cents) ?? 0,
      paid_cents: paid,
      place_share_cents: centsOrNull(b.place_share_cents),
      mesita_share_cents: centsOrNull(b.mesita_share_cents),
      credits_now_cents: centsOrNull(b.credits_now_cents) ?? paid,
      bonus_cents: centsOrNull(b.bonus_cents) ?? 0,
      bonus_available_at: typeof b.bonus_available_at === "string" ? b.bonus_available_at : null,
      credit_line_cents: centsOrNull(b.credit_line_cents) ?? paid,
      payment_method: String(b.payment_method ?? "card"),
      stripe_fee_cents: centsOrNull(a.stripe_fee_cents),
      stripe_fee_currency: typeof a.stripe_fee_currency === "string" ? a.stripe_fee_currency.toUpperCase() : null,
      stripe_fee_payer: a.stripe_fee_payer === "account" || a.stripe_fee_payer === "application" ? a.stripe_fee_payer : null,
      mesita_net_cents: centsOrNull(a.mesita_net_cents),
      mesita_fee_refunded_cents: centsOrNull(a.mesita_fee_refunded_cents) ?? 0,
      mesita_fee_at_charge: a.mesita_fee_at_charge === true,
    },
  };
}
