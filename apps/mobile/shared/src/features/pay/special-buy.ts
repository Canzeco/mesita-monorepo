import type { HeldSpecial } from "@/features/place";
import type { SpecialOfferRow } from "@/generated/shared/place-detail";
import { isSpecialVoucher } from "@/generated/shared/money-state";
import { EdgeError } from "@/lib/edge";

import type { ChargedCard, PrepayCardStep } from "./voucher-api";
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
// ONE REQUEST ID UNTIL THE PURCHASE ENDS (specialAttemptKey, nextBuy). The
// server opens at most one purchase per request id, also for two sends at
// once, so every tap by card carries the same one, whatever the card or the
// price, until the purchase is paid, failed, expired or closed. No other
// refusal proves that an earlier send opened nothing.

/** How many units a buy of `voucher` sends: always one for a Special
 *  voucher, whatever the address asked; the asked quantity otherwise. */
export function buyUnits(voucher: string, qty: number): number {
  return isSpecialVoucher(voucher) ? 1 : qty;
}

/** The attempt of a Special buy by card: the guest, the place and the
 *  voucher. The card and the price are left out on purpose, so changing them
 *  while a purchase is undecided can never take a new request id. */
export function specialAttemptKey(a: { guestId: string | null; placeId: string; voucher: string }): string {
  return `special:${a.guestId}:${a.placeId}:${a.voucher}`;
}

/** What Pay does now: check a purchase the server named, or send the buy.
 *  With its purchase still unknown, exactly what the guest agreed to goes
 *  again; once a send of it was refused, the card and price on screen do.
 *  Null when there is nothing to send. */
export function nextBuy(
  held: HeldSpecial | undefined,
  now: { row: SpecialOfferRow | undefined; cardId: string | undefined },
): { act: "check"; held: HeldSpecial } | { act: "send"; row: SpecialOfferRow; cardId: string } | null {
  if (held && held.purchaseId !== null) return { act: "check", held };
  const row = held && !held.unlocked ? held.row : (now.row ?? held?.row);
  const cardId = (held && !held.unlocked ? held.cardId : null) ?? now.cardId;
  return row && cardId ? { act: "send", row, cardId } : null;
}

/** What a thrown buy says about its own send. `lost`: it may have opened a
 *  purchase (no answer, a 5xx, an unreadable one). `refused`: the guest may
 *  change the card or the price. `waiting`: the same buy goes again (already
 *  on its way, or it never left the phone). */
export function sendEnd(err: unknown): "lost" | "refused" | "waiting" {
  // A 502, but a sure answer: the server released the purchase before asking
  // the bank for anything (voucher-card.ts).
  if (err instanceof EdgeError && err.code === "card_failed") return "refused";
  if (!(err instanceof EdgeError) || err.retry === "reconcile-first") return "lost";
  return err.kind === "refusal" && err.code !== "in_progress" ? "refused" : "waiting";
}

/** The refusals the server gives only after it looked for this request id's
 *  purchase and found none (voucher-buy.ts: the replay is read first). Not
 *  card_not_found, a closed place or in_progress: those can answer one that
 *  exists. */
const NO_PURCHASE = new Set(["special_off", "special_sold_out", "special_unavailable", "price_changed", "place_cap", "guest_cap", "daily_limit"]);
export const foundNoPurchase = (code: string | null): boolean => code !== null && NO_PURCHASE.has(code);

/** What checking a known purchase found. `closed`: it ended unpaid. `wait`:
 *  its own status decides. */
export type HeldCheck =
  | { end: "bought"; purchaseId: string; charged: ChargedCard | null }
  | { end: "closed"; code: string }
  | { end: "wait"; purchaseId: string; charged: ChargedCard | null };

/** PAY ON A PURCHASE THE SERVER NAMED: it is checked, never bought again.
 *
 *  By card, `replay` (replayVoucherBuy) sends the same request id with no
 *  price: the server answers from that id's one purchase and its one
 *  PaymentIntent, handing the bank check back, or refuses. A refusal means
 *  this id cannot finish it (it may be an earlier purchase the server resumed
 *  under another id), so `cancel` closes it: the server cancels its
 *  PaymentIntent first, says "credited" when it was already paid, and refuses
 *  while the bank is deciding. It never buys again with a price: that could
 *  open a second purchase.
 *
 *  By wallet the sheet is never shown again: that could only ask for the
 *  money twice. `cancel` settles it the same way: bought when it was paid,
 *  closed when it was not, and still waiting while the bank decides. */
export async function checkHeldBuy(
  held: { cardId: string | null; purchaseId: string; charged: ChargedCard | null },
  deps: {
    replay: (cardId: string) => Promise<{ purchaseId: string; card: PrepayCardStep; chargedCard: ChargedCard | null }>;
    bankCheck: (step: PrepayCardStep) => Promise<unknown>;
    cancel: (purchaseId: string) => Promise<"cancelled" | "credited">;
  },
): Promise<HeldCheck> {
  const wait: HeldCheck = { end: "wait", purchaseId: held.purchaseId, charged: held.charged };
  const close = async (): Promise<HeldCheck> => {
    const result = await deps.cancel(held.purchaseId).catch(() => null);
    if (result === "credited") return { end: "bought", purchaseId: held.purchaseId, charged: held.charged };
    return result === "cancelled" ? { end: "closed", code: "closed" } : wait;
  };
  if (held.cardId === null) return await close();
  try {
    const { purchaseId, card, chargedCard } = await deps.replay(held.cardId);
    const charged = chargedCard ?? held.charged;
    if (card.status === "succeeded") return { end: "bought", purchaseId, charged };
    if (card.status === "requires_action") await deps.bankCheck(card).catch(() => undefined);
    return { end: "wait", purchaseId, charged };
  } catch (err) {
    const code = err instanceof EdgeError ? err.code : null;
    if (code !== null && buyAttemptClosed(code, false)) return { end: "closed", code };
    // No sure answer, or the bank is deciding: its own status says.
    if (sendEnd(err) !== "refused" || code === "card_failed") return wait;
    return await close();
  }
}
