import { moneyLabel } from "@/generated/shared/lib/money";
import type { VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";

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
export type PayPick = { key: VoucherKey; qty: number; max: number; total: VoucherCatalogLine; pay: string; get: string };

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
