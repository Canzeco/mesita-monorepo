// THE PLACE'S ROOM, ONE ANSWER (MESITA-5744, Pato, 2026-12-04, Genesis B2
// point 5): "Sold out" means one thing only, a voucher larger than the
// place's available credit. A place with no approved, live credit line has
// sold nothing: it cannot issue credit yet, and the guest reads "No offers".
// One pure rule for the place's offer read (vouchersOnSale, vouchers.ts) and
// the list rows (vouchersFitRoom, business/payments-list-row.ts). A leaf: it imports
// nothing, so both can read it without a cycle.

/** Room under the place's Credits Limit: what guests hold now (money in
 *  flight included, wallet_place_outstanding) and the limit, Σ its live
 *  credit lines (place_credit_limit_info; each line holds more than zero, so
 *  0 is "no live line"). Null when the read failed: unknown, never "no
 *  line" (the page still offers; the buy door re-checks). */
export type CreditRoom = { outstandingCents: number; limitCents: number | null } | null;

/** Why the room stops Prepay, or null when it does not: `no_line` (no
 *  approved, live credit line: a limit of 0, or null for a place the read
 *  did not find), `limit` (the cheapest voucher on sale does not fit: Sold
 *  out). An unknown room (null or absent) never stops it. Pure. */
export function roomPause(room: CreditRoom | undefined, cheapestCreditCents: number): "no_line" | "limit" | null {
  if (!room) return null;
  if (hasNoLine(room)) return "no_line";
  return room.outstandingCents + cheapestCreditCents > (room.limitCents as number) ? "limit" : null;
}

/** The place holds no approved, live credit line. Unknown (null) is not
 *  "no line". Pure. */
export function hasNoLine(room: CreditRoom | undefined): boolean {
  return !!room && (room.limitCents === null || room.limitCents <= 0);
}
