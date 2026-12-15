import { moneyLabel } from "@/generated/shared/lib/money";
import type { VoucherCatalogLine, VoucherKey } from "@/generated/shared/place-detail";

/** THE PAY BUTTON'S ONE PICK (MESITA-6373, the web's vouchers.tsx
 *  payGetAmounts): the offer the guest wants, only when it can be bought
 *  and has a catalog line, with the two amounts the button shows. The key
 *  here is the one the buy screen receives, so the button never names one
 *  offer while the checkout opens another. Amounts are the server's catalog
 *  line: the price, and the price plus the bonus (never negative). */
export type PayPick = { key: VoucherKey; pay: string; get: string };

export function payPick(
  want: VoucherKey | null,
  catalog: Partial<Record<VoucherKey, VoucherCatalogLine>> | undefined,
  currency: string,
  buyable: (key: VoucherKey) => boolean,
): PayPick | null {
  if (!want || !buyable(want)) return null;
  const line = catalog?.[want];
  if (!line) return null;
  return {
    key: want,
    pay: moneyLabel(line.price_cents, currency),
    get: moneyLabel(line.price_cents + Math.max(0, line.bonus_cents), currency),
  };
}
