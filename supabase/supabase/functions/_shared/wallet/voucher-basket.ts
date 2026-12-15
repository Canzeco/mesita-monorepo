// The basket of a voucher buy (MESITA-3841): what the request's body may
// carry, and the basket as units and lines. Pure. Split from vouchers.ts
// (MESITA-7043).

import { MONEY_VOUCHER_KEYS, type MoneyVoucherKey } from "./money-state.ts";

// ── The basket (MESITA-3841) ───────────────────────────────────────────────

/** One line of a basket as the client sends it. `expected` (the body's
 *  `expected_cents`, MESITA-5134) is the one unit's price and credit the
 *  guest saw; absent on an old bundle, which priceChanged refuses. */
export type BasketItem = { voucher: MoneyVoucherKey; qty: number; expected?: ExpectedCents | null };
export type ExpectedCents = { price_cents: number; credit_cents: number };

function expectedOf(v: unknown): ExpectedCents | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return Number.isInteger(o.price_cents) && Number.isInteger(o.credit_cents)
    ? { price_cents: o.price_cents as number, credit_cents: o.credit_cents as number }
    : null;
}

/** At most this many of one voucher in a basket (Small). */
export const BASKET_MAX_QTY = 5;
/** One unit: Welcome (once per guest per place) and
 *  Big (MESITA-5134: "One Big per purchase"; kept at MX$2,000, MESITA-6667:
 *  a guest who wants more buys again). */
export const BASKET_ONE_ONLY: ReadonlySet<MoneyVoucherKey> = new Set(["voucher_welcome", "voucher_5000"]);

/** Vouchers that existed and are not sold any more: STORIES ARE GONE (Pato,
 *  2026-11-22, MESITA-4641). Old purchases keep their key; a buy is refused
 *  with `voucher_retired` (409), never a bare bad_body. */
// MESITA-4698: Welcome and VIP are cashback lines now, not vouchers.
// MESITA-5124: Welcome is a voucher again; VIP and Story stay retired.
// MESITA-5455: VIP left the catalog; its key stays here so an old client's
// buy reads voucher_retired, never a bare bad_body.
export const RETIRED_VOUCHERS: ReadonlySet<string> = new Set(["voucher_story", "voucher_vip"]);

/** MESITA-5145: where a buy started, stored on wallet_purchases.origin. */
export type PurchaseOrigin = "pay_bill";

/** The body's optional `origin`: absent or null is none; "pay_bill" is the
 *  Pay Bill offer; anything else is refused (400 bad_body field=origin).
 *  Pure. */
export function parseOrigin(v: unknown): { ok: true; origin: PurchaseOrigin | null } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, origin: null };
  if (v === "pay_bill") return { ok: true, origin: "pay_bill" };
  return { ok: false, error: "origin must be pay_bill or absent" };
}

/** The request's basket: `items: [{voucher, qty, expected_cents}]`, or the
 *  old one-voucher `voucher` (+ `expected_cents`) as a basket of one. Known
 *  keys, whole qty 1..5, Welcome and Big at most 1, no key twice. A
 *  malformed expected_cents reads as absent (priceChanged refuses it). Pure. */

export function parseBasket(body: { items?: unknown; voucher?: unknown; expected_cents?: unknown }): { ok: true; items: BasketItem[] } | { ok: false; error: string; code?: "voucher_retired" } {
  const asked = body.items === undefined || body.items === null
    ? [body.voucher]
    : Array.isArray(body.items) ? body.items.map((i) => (i ?? {} as Record<string, unknown>).voucher) : [];
  if (asked.some((v) => typeof v === "string" && RETIRED_VOUCHERS.has(v))) {
    return { ok: false, code: "voucher_retired", error: "This offer is no longer available" };
  }
  const isKey = (v: unknown): v is MoneyVoucherKey => typeof v === "string" && (MONEY_VOUCHER_KEYS as readonly string[]).includes(v);
  if (body.items === undefined || body.items === null) {
    if (!isKey(body.voucher)) return { ok: false, error: "voucher must be one of the catalog's keys" };
    return { ok: true, items: [{ voucher: body.voucher, qty: 1, expected: expectedOf(body.expected_cents) }] };
  }
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MONEY_VOUCHER_KEYS.length) {
    return { ok: false, error: `items must list one to ${MONEY_VOUCHER_KEYS.length} vouchers` };
  }
  const seen = new Set<string>();
  const items: BasketItem[] = [];
  for (const raw of body.items) {
    const it = (raw ?? {}) as Record<string, unknown>;
    if (!isKey(it.voucher)) return { ok: false, error: "each item's voucher must be one of the catalog's keys" };
    if (seen.has(it.voucher)) return { ok: false, error: "each voucher appears once; use qty" };
    seen.add(it.voucher);
    const max = BASKET_ONE_ONLY.has(it.voucher) ? 1 : BASKET_MAX_QTY;
    if (typeof it.qty !== "number" || !Number.isInteger(it.qty) || it.qty < 1 || it.qty > max) {
      return { ok: false, error: `qty must be a whole number from 1 to ${max}` };
    }
    items.push({ voucher: it.voucher, qty: it.qty, expected: expectedOf(it.expected_cents) });
  }
  return { ok: true, items };
}

/** Catalog order, Welcome first: the lead is the first unit, so Welcome's
 *  once-per-guest index answers on the lead's write exactly as a one-voucher
 *  buy does. Then the sizes. */
const BASKET_ORDER: readonly MoneyVoucherKey[] = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

/** The basket as voucher units, one per row to write: the lead first. Pure. */
export function basketUnits(items: readonly BasketItem[]): MoneyVoucherKey[] {
  const sorted = [...items].sort((a, b) => BASKET_ORDER.indexOf(a.voucher) - BASKET_ORDER.indexOf(b.voucher));
  return sorted.flatMap((i) => Array.from({ length: i.qty }, () => i.voucher));
}

/** Units back to lines, in the basket's order. Pure. */
export function basketItems(units: readonly MoneyVoucherKey[]): BasketItem[] {
  const out: BasketItem[] = [];
  for (const k of units) {
    const last = out.find((i) => i.voucher === k);
    if (last) last.qty += 1;
    else out.push({ voucher: k, qty: 1 });
  }
  return out;
}

/** The same basket? Compares units as multisets. Pure. */
export function sameUnits(a: readonly (string | null)[], b: readonly (string | null)[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].map(String).sort();
  const y = [...b].map(String).sort();
  return x.every((v, i) => v === y[i]);
}
