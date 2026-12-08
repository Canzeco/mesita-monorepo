import { bonusAfterSec, prepayOnSale, RETIRED_VOUCHERS } from "@/generated/shared/lib/offers";
import type { PlaceDetail } from "@/generated/shared/place-detail";

type Money = NonNullable<PlaceDetail["money"]>;

/** THE PREPAY BLOCK AFTER A RESERVATION (Pato, 2026-12-08, MESITA-6379):
 *  the guest decides hours ahead and prepays, so the bonus wait lands the
 *  bonus before they sit down. `pct` is the best bonus the guest can buy
 *  here (each voucher on sale and not Sold out, its catalog line's bonus over
 *  its price, rounded, the same whole percent as the Offers tile);
 *  `beforeTable` is whether that voucher's bonus lands before the table's
 *  time. Null when the place sells nothing with a bonus: no block. */
export type PrepayNudge = { pct: number; beforeTable: boolean };

/** A local copy of the best-bonus rule: MESITA-6374 may add a shared helper
 *  to place-profile's offers.ts; this one reads the same fields. */
export function bestPrepay(money: Money | null | undefined): { pct: number; waitSec: number } | null {
  if (!money || !prepayOnSale(money)) return null;
  let best: { pct: number; waitSec: number } | null = null;
  for (const key of money.sell) {
    if (RETIRED_VOUCHERS.includes(key)) continue;
    if (money.stock?.[key]?.state === "sold_out") continue;
    const line = money.catalog?.[key];
    if (!line || line.price_cents <= 0) continue;
    const pct = Math.round((line.bonus_cents / line.price_cents) * 100);
    if (pct <= 0) continue;
    const waitSec = bonusAfterSec(line);
    // Ties: the shorter wait, so "before you arrive" holds for more tables.
    if (!best || pct > best.pct || (pct === best.pct && waitSec < best.waitSec)) best = { pct, waitSec };
  }
  return best;
}

export function prepayNudge(money: Money | null | undefined, tableAtMs: number | null, nowMs: number): PrepayNudge | null {
  const best = bestPrepay(money);
  if (!best) return null;
  // An unknown table time reads as soon: never promise the bonus in time.
  const beforeTable = tableAtMs !== null && Number.isFinite(tableAtMs) && tableAtMs - nowMs >= best.waitSec * 1000;
  return { pct: best.pct, beforeTable };
}
