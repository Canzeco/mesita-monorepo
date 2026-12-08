import { bonusAfterSec, rowOfferSlides } from "@/generated/shared/lib/offers";
import type { PlaceDetail } from "@/generated/shared/place-detail";

type Money = NonNullable<PlaceDetail["money"]>;

/** THE PREPAY BLOCK AFTER A RESERVATION (Pato, 2026-12-08, MESITA-6379):
 *  the guest decides hours ahead and prepays, so the bonus wait lands the
 *  bonus before they sit down. `pct` is the Offers tile's number, the best
 *  bonus the guest can buy here (`rowOfferSlides`, MESITA-6374);
 *  `beforeTable` is whether that voucher's bonus lands before the table's
 *  time. Null when the place sells nothing with a bonus: no block. */
export type PrepayNudge = { pct: number; beforeTable: boolean };

/** The Offers tile's best voucher (MESITA-6384): its bonus and its wait.
 *  One difference from the tile: when every voucher is Sold out the tile
 *  still shows the best on sale, but the guest can't buy it, so no block. */
export function bestPrepay(money: Money | null | undefined): { pct: number; waitSec: number } | null {
  if (!money) return null;
  const slide = rowOfferSlides(money)[0];
  // The slide names its voucher as a string; `sell` carries the typed key.
  const key = money.sell.find((k) => k === slide?.voucher);
  if (!key || slide?.bonus === undefined) return null;
  if (money.stock?.[key]?.state === "sold_out") return null;
  return { pct: slide.bonus, waitSec: bonusAfterSec(money.catalog?.[key]) };
}

export function prepayNudge(money: Money | null | undefined, tableAtMs: number | null, nowMs: number): PrepayNudge | null {
  const best = bestPrepay(money);
  if (!best) return null;
  // An unknown table time reads as soon: never promise the bonus in time.
  const beforeTable = tableAtMs !== null && Number.isFinite(tableAtMs) && tableAtMs - nowMs >= best.waitSec * 1000;
  return { pct: best.pct, beforeTable };
}
