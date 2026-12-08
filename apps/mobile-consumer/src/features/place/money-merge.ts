import type { PlaceDetail } from "@/generated/shared/place-detail";

type Money = PlaceDetail["money"];

/** The money read as the place screen needs it: is it asked at all, is the
 *  first answer still out, and what it last said (null = no offer here). */
export type MoneyRead = { enabled: boolean; pending: boolean; data: Money | null | undefined };

/** The place's money for the screen (MESITA-6357): the money read's answer
 *  wins once it has one, "no offer" included; until then the place row's own
 *  money stands. A later failed read keeps the last answer. `loading` is true
 *  only while the first answer is out, so Offers says "…" and is not Off. */
export function mergeMoney(rowMoney: Money, read: MoneyRead): { money: Money; loading: boolean } {
  if (!read.enabled) return { money: rowMoney, loading: false };
  if (read.data !== undefined) return { money: read.data ?? undefined, loading: false };
  return { money: rowMoney, loading: read.pending };
}
