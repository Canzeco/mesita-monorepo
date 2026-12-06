"use server";

// Admin › Offers (MESITA-3918): a thin wrapper over admin-voucher-prices-get
// and the package's one save door, admin-cashback-defaults-save. The
// package row (cashback_defaults) is the editable part: the bonuses
// (MESITA-5134), the preview order, Mesita's fee, and the voucher prices
// (MESITA-5586: a base per currency and a multiplier per voucher).

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { ticketStatus, voucherTicketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import {
  PACKAGE_FIELDS,
  PRICE_MULT_FIELDS,
  readDefaults,
  readPriceConfig,
  readPriceLimits,
  samePrices,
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
const NO_STAMP = "Reload this page, then save: it was loaded before the server could check for newer changes.";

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
const PACKAGE_CHANGED = "Someone else changed the bonuses since this page loaded. Nothing was saved. Reload to see the current bonuses, then save again.";

/** MESITA-5134: save the package every place runs. A broken rule answers 400
 *  `invalid_package` with the sentence naming it, shown as is.
 *  MESITA-6016: only the numbers this page changed are sent (the server keeps
 *  every absent one), with `stamp`, the `package_stamp` the page last read
 *  (the load, or its own last save). A save whose stamp is not the stored
 *  bonuses' (another admin saved since) answers 409 `config_conflict` and
 *  writes nothing, so an old tab can never undo a newer bonus change. */
export async function saveCashbackDefaults(
  draft: CashbackDefaults,
  saved: CashbackDefaults,
  stamp: string | null,
): Promise<ActionResult<{ cashback_defaults: CashbackDefaults; package_stamp: string | null }>> {
  if (!stamp) return { ok: false, error: NO_STAMP };
  const changed = PACKAGE_FIELDS.filter((k) => draft[k] !== saved[k]);
  const body = { ...Object.fromEntries(changed.map((k) => [k, draft[k]])), expected_package_stamp: stamp };
  const r = await efInvoke<{ cashback_defaults: CashbackDefaults; package_stamp?: unknown }>("admin-cashback-defaults-save", body);
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: PACKAGE_CHANGED };
    return { ok: false, error: r.error };
  }
  const next = readDefaults(r.data.cashback_defaults);
  if (!next) return { ok: false, error: "Saved, but the answer had no package. Reload to see it." };
  if (changed.some((k) => next[k] !== draft[k])) {
    return { ok: false, error: "Not saved: the server is still updating. Try again in a few minutes." };
  }
  return { ok: true, cashback_defaults: next, package_stamp: stampOf(r.data.package_stamp) };
}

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
const PRICES_CHANGED = "Someone else changed the voucher prices since this page loaded. Nothing was saved. Reload to see the current prices, then save again.";

/** MESITA-5586: saves the voucher prices alone (the bonuses, the order and
 *  the fee stay as saved): the base per currency and the four multipliers. A
 *  broken rule answers 400 `invalid_prices` with the sentence naming it,
 *  shown as is. The answer must carry the prices just sent: an Edge Function
 *  from before MESITA-5586 ignores the keys and answers ok, which would read
 *  "Saved" with nothing stored.
 *  MESITA-5634: `stamp` is the `price_stamp` the page last read (the load, or
 *  its own last save). The server refuses a save whose stamp is not the
 *  stored prices' (another admin saved since) with 409 `config_conflict` and
 *  writes nothing; the answer's `price_stamp` is the next save's. */
export async function saveVoucherPrices(c: VoucherPriceConfig, stamp: string | null): Promise<ActionResult<{ price_config: VoucherPriceConfig; price_stamp: string | null }>> {
  const body = { voucher_base_cents: c.voucher_base_cents, ...Object.fromEntries(PRICE_MULT_FIELDS.map((f) => [f, c[f]])), expected_price_stamp: stamp };
  const r = await efInvoke<{ cashback_defaults: unknown; price_stamp?: unknown }>("admin-cashback-defaults-save", body);
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: PRICES_CHANGED };
    return { ok: false, error: r.error };
  }
  const saved = readPriceConfig(r.data.cashback_defaults);
  if (!saved || !samePrices(saved, c)) {
    return { ok: false, error: "Not saved: the server is still updating. Try again in a few minutes." };
  }
  return { ok: true, price_config: saved, price_stamp: stampOf(r.data.price_stamp) };
}

/** What the fee card says when its save is refused as stale (MESITA-6016). */
const FEE_CHANGED = "Someone else changed Mesita's fee since this page loaded. Nothing was saved. Reload to see the current fee, then save again.";

/** MESITA-5409: saves the fee range alone (the package stays as saved).
 *  out_of_range names the input and its bounds.
 *  MESITA-6016: `stamp` is the `fee_stamp` the page last read; a stale one
 *  answers 409 `config_conflict` and nothing is written. */
export async function saveFeeRange(f: FeeRange, stamp: string | null): Promise<ActionResult<{ fee_range: FeeRange; fee_stamp: string | null }>> {
  if (!stamp) return { ok: false, error: NO_STAMP };
  const r = await efInvoke<{ cashback_defaults: { voucher_fee_min_bps?: number; voucher_fee_max_bps?: number; voucher_fee_bps?: number }; fee_stamp?: unknown }>(
    "admin-cashback-defaults-save",
    { voucher_fee_min_bps: f.min_bps, voucher_fee_max_bps: f.max_bps, voucher_fee_bps: f.fee_bps, expected_fee_stamp: stamp },
  );
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: FEE_CHANGED };
    return { ok: false, error: r.error };
  }
  const d = r.data.cashback_defaults ?? {};
  if (d.voucher_fee_bps !== f.fee_bps || d.voucher_fee_min_bps !== f.min_bps || d.voucher_fee_max_bps !== f.max_bps) {
    return { ok: false, error: "Not saved: the server is still updating. Try again in a few minutes." };
  }
  return { ok: true, fee_range: f, fee_stamp: stampOf(r.data.fee_stamp) };
}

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
export type VoucherSales = { /** The read hit its ceiling: every count is a floor. */ capped: boolean; window_weeks: number; weeks: VoucherSalesWeek[]; disputes: VoucherDispute[]; purchases: VoucherPurchaseRow[] };

/** A voucher purchase's ticket as Mesita staff see it (MESITA-5603): the
 *  owner's Monitor breakdown, built by the same server code, plus Stripe's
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
