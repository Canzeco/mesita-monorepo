import { moneyLabel } from "@/generated/shared/lib/money";
import i18n from "@/lib/i18n/config";

import type { WalletEntry } from "./api";
import { landings, leftIn } from "./entries";

/** No more bonus lines than this on a card; a fourth reads "+N more". */
const BONUS_LINES = 3;

export type BonusLine = { key: string; left: string; amount: string };

/** THE BONUSES STILL TO LAND ON A PLACE'S CARD (MESITA-8095): one line each,
 *  the soonest first. A bonus the server holds with no time yet is one line,
 *  the sum. */
export function bonusLines(
  card: { pendingCents: number; currency: string; entries: Pick<WalletEntry, "pending" | "available_at" | "amount_cents">[] },
  now: number,
): { bonuses: BonusLine[]; more: string | null } {
  const coming = landings(card.entries, now);
  const plus = (cents: number) => `+${moneyLabel(cents, card.currency)}`;
  if (coming.length === 0) {
    return { bonuses: card.pendingCents > 0 ? [{ key: "pending", left: i18n.t("pay.mini.card.soon"), amount: plus(card.pendingCents) }] : [], more: null };
  }
  return {
    bonuses: coming.slice(0, BONUS_LINES).map((landing, i) => ({ key: `${landing.at}-${i}`, left: leftIn(landing.at, now), amount: plus(landing.cents) })),
    more: coming.length > BONUS_LINES ? i18n.t("pay.mini.card.more", { n: coming.length - BONUS_LINES }) : null,
  };
}
