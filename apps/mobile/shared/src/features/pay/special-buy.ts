import type { HeldSpecial } from "@/features/place";
import { isSpecialVoucher } from "@/generated/shared/money-state";
import type { MoneyCode } from "@/generated/shared/money-codes";
import { EdgeError } from "@/lib/edge";

import type { ChargedCard, PrepayCardStep } from "./api";
import { buyAttemptClosed } from "./buy-attempt";

// BUYING A SPECIAL VOUCHER (MESITA-7727; docs/vouchers/special.md). The buy
// screen's rules for it, kept pure so they can be tested:
//
// ONE UNIT, ALONE. The server refuses a Special voucher with any other
// quantity or line (400 special_alone), so the screen never sends one.
//
// A REFUSAL LISTS AGAIN, IT NEVER PAYS AGAIN. special_sold_out (another
// guest took the last one), special_unavailable and special_off (the place
// or Mesita stopped selling it) are answered before any charge. The screen
// reads the place's Special vouchers again, so the row shows what is left or
// goes away, and says its line. It sends no second buy by itself.
//
// AN UNDECIDED PURCHASE IS CHECKED, NEVER BOUGHT AGAIN (checkHeldBuy).

/** How many units a buy of `voucher` sends: always one for a Special
 *  voucher, whatever the address asked; the asked quantity otherwise. */
export function buyUnits(voucher: string, qty: number): number {
  return isSpecialVoucher(voucher) ? 1 : qty;
}

/** Whether a buy that threw may still have opened a purchase: its answer was
 *  lost (no answer, a 5xx, an unreadable one) or it is on its way. Any other
 *  refusal, and a buy that never left the phone, opened none. */
export function buyUndecided(err: unknown): boolean {
  return err instanceof EdgeError && (err.retry === "reconcile-first" || err.code === "in_progress");
}

/** What the server answers a request id that has no purchase, sent with no
 *  price: its offer gates, then price_changed (voucher-buy.ts, in order). */
const NOT_OPENED: ReadonlySet<string> = new Set<MoneyCode>([
  "special_off",
  "special_sold_out",
  "special_unavailable",
  "currency_mismatch",
  "no_account",
  "paused",
  "not_available",
  "not_yet",
  "needs_card_payments",
  "needs_instagram",
  "below_minimum",
  "price_changed",
]);

/** What checking a held purchase found. `closed`: it ended unpaid. `none`:
 *  its answer had been lost, and nothing was opened. `wait`: its own status
 *  decides; no purchaseId when the server could still not say. */
export type HeldCheck =
  | { end: "bought"; purchaseId: string; charged: ChargedCard | null }
  | { end: "closed" | "none"; code: string }
  | { end: "wait"; purchaseId: string | null; charged: ChargedCard | null };

/** PAY ON A HELD SPECIAL PURCHASE: it checks that purchase and can never open
 *  another one.
 *
 *  By card, `replay` (replayVoucherBuy) sends the same request id with no
 *  price: the server answers from that id's one purchase and its one
 *  PaymentIntent, handing the bank check back, or refuses.
 *
 *  By wallet nothing is sent: the sheet already confirmed, and showing it
 *  again could only ask for the money twice. */
export async function checkHeldBuy(
  held: Pick<HeldSpecial, "cardId" | "purchaseId" | "charged">,
  deps: {
    replay: (cardId: string) => Promise<{ purchaseId: string; card: PrepayCardStep; chargedCard: ChargedCard | null }>;
    bankCheck: (step: PrepayCardStep) => Promise<unknown>;
  },
): Promise<HeldCheck> {
  const wait: HeldCheck = { end: "wait", purchaseId: held.purchaseId, charged: held.charged };
  if (held.cardId === null) return wait;
  try {
    const { purchaseId, card, chargedCard } = await deps.replay(held.cardId);
    const charged = chargedCard ?? held.charged;
    if (card.status === "succeeded") return { end: "bought", purchaseId, charged };
    if (card.status === "requires_action") await deps.bankCheck(card).catch(() => undefined);
    return { end: "wait", purchaseId, charged };
  } catch (err) {
    const code = err instanceof EdgeError ? err.code : null;
    if (code !== null && buyAttemptClosed(code, false)) return { end: "closed", code };
    // A known purchase is decided by its own status, whatever was refused
    // here (it may be an earlier one the server resumed, under another id).
    if (held.purchaseId === null && code !== null && NOT_OPENED.has(code)) return { end: "none", code };
    return wait;
  }
}
