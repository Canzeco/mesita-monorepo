import { isSpecialVoucher } from "@/generated/shared/money-state";
import type { MoneyCode } from "@/generated/shared/money-codes";

// BUYING A SPECIAL VOUCHER (MESITA-7727; docs/vouchers/special.md). The buy
// screen's two rules for it, kept pure so they can be tested:
//
// ONE UNIT, ALONE. The server refuses a Special voucher with any other
// quantity or line (400 special_alone), so the screen never sends one.
//
// A REFUSAL LISTS AGAIN, IT NEVER PAYS AGAIN. special_sold_out (another
// guest took the last one), special_unavailable and special_off (the place
// or Mesita stopped selling it) are answered before any charge. The screen
// reads the place's Special vouchers again, so the row shows what is left or
// goes away, and says its line. It sends no second buy by itself.

/** How many units a buy of `voucher` sends: always one for a Special
 *  voucher, whatever the address asked; the asked quantity otherwise. */
export function buyUnits(voucher: string, qty: number): number {
  return isSpecialVoucher(voucher) ? 1 : qty;
}

/** The refusals after which the Special vouchers are listed again. */
const SPECIAL_RELIST: readonly MoneyCode[] = ["special_sold_out", "special_unavailable", "special_off", "special_alone"];

/** What a refused buy asks of the screen: `relist` reads the place's Special
 *  vouchers again. `retry` is always false: no refusal makes the screen send
 *  the buy again; only the guest's next tap does. */
export function specialRefusalStep(code: string | null): { relist: boolean; retry: false } {
  return { relist: code !== null && (SPECIAL_RELIST as readonly string[]).includes(code), retry: false };
}
