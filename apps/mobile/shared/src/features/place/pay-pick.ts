import { moneyLabel } from "@/generated/shared/lib/money";
import { specialBuyable } from "@/generated/shared/lib/offers";
import type { SpecialVoucherKey } from "@/generated/shared/money-state";
import type { SpecialOfferRow, VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";

/** The most of one voucher in one purchase (MESITA-7238), the server's own
 *  cap (BASKET_MAX_QTY); it refuses past it whatever this says. */
export const MAX_QTY = 5;

/** `qty` units of one catalog line, added up for the screen. The server
 *  checks one unit's price and multiplies by itself. */
export function linesTotal(line: VoucherCatalogLine, qty: number): VoucherCatalogLine {
  return { ...line, price_cents: line.price_cents * qty, bonus_cents: line.bonus_cents * qty, credit_cents: line.credit_cents * qty };
}

/** The quantity in the buy screen's address: 1 to 5, else one. */
export function qtyParam(value: unknown): number {
  const n = typeof value === "string" && /^[1-9]$/.test(value) ? Number(value) : 1;
  return n <= MAX_QTY ? n : 1;
}

/** THE PAY BUTTON'S ONE PICK (MESITA-6373, the web's vouchers.tsx
 *  payGetAmounts): the offer the guest wants, only when it can be bought
 *  and has a catalog line, with the two amounts the button shows. The key
 *  and the quantity here are the ones the buy screen receives, so the button
 *  never names one offer while the checkout opens another. Amounts are the
 *  server's catalog line times the quantity (MESITA-7238), which never goes
 *  past what fits in the place's credit (`stockMax`; null when unknown). */
export type PayPick<K extends string = VoucherKey> = { key: K; qty: number; max: number; total: VoucherCatalogLine; pay: string; get: string };

/** A SPECIAL VOUCHER AS THE PICK (MESITA-7727): the server's row for the
 *  key, only when this guest can buy it now. ALWAYS ONE UNIT, whatever was
 *  asked: the server refuses a Special voucher with any other quantity or
 *  line (special_alone). The amounts are the row's own. */
export function specialPick(want: string | null | undefined, rows: readonly SpecialOfferRow[], currency: string): PayPick<SpecialVoucherKey> | null {
  const row = rows.find((r) => r.voucher === want);
  if (!row || !specialBuyable(row)) return null;
  const total: VoucherCatalogLine = {
    price_cents: row.price_cents,
    bonus_cents: row.bonus_cents,
    credit_cents: row.credit_cents,
    available_after_sec: row.available_after_sec,
    ...(row.bonus_after_sec !== undefined ? { bonus_after_sec: row.bonus_after_sec } : {}),
  };
  return {
    key: row.voucher,
    qty: 1,
    max: 1,
    total,
    pay: moneyLabel(total.price_cents, currency),
    get: moneyLabel(total.price_cents + Math.max(0, total.bonus_cents), currency),
  };
}

export function payPick(
  want: VoucherKey | null,
  catalog: Partial<Record<VoucherKey, VoucherCatalogLine>> | undefined,
  currency: string,
  buyable: (key: VoucherKey) => boolean,
  wantQty = 1,
  stockMax: number | null = null,
): PayPick | null {
  if (!want || !buyable(want)) return null;
  const line = catalog?.[want];
  if (!line) return null;
  const max = Math.max(1, Math.min(MAX_QTY, stockMax ?? MAX_QTY));
  const qty = Math.max(1, Math.min(wantQty, max));
  const total = linesTotal(line, qty);
  return {
    key: want,
    qty,
    max,
    total,
    pay: moneyLabel(total.price_cents, currency),
    get: moneyLabel(total.price_cents + Math.max(0, total.bonus_cents), currency),
  };
}
