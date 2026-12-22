import { useSyncExternalStore } from "react";

import { getSession, onSession, useSession } from "@/features/auth";
import type { SpecialOfferRow } from "@/generated/shared/place-detail";

// A SPECIAL PURCHASE STILL UNDECIDED (MESITA-7727). An open purchase holds
// its own credit out of the advance and the guest's limit, so it can take its
// own row off the list: the last one reads sold out, or max_qty 0. The row it
// was bought with is kept here, outside the screen, so the guest can still
// check that payment (pay/special-buy.ts checkHeldBuy). In the app's memory
// only, and gone when the guest who paid signs out. It lives in this feature
// because the Offers screen reads it too, to lead back to the buy screen.

export type HeldSpecial = {
  guestId: string | null;
  placeId: string;
  /** The row as the guest saw it when they tapped Pay. */
  row: SpecialOfferRow;
  /** The buy screen's attempt (buyAttemptKey) and its request id. */
  key: string;
  requestId: string;
  /** The saved card it was sent with; null for Apple Pay or Google Pay. */
  cardId: string | null;
  /** Null while the buy's own answer is out, or was lost. */
  purchaseId: string | null;
  /** The card a resumed purchase charges, when the server named it. */
  charged: { brand: string; last4: string } | null;
};

let held: readonly HeldSpecial[] = [];
const listeners = new Set<() => void>();

function set(next: readonly HeldSpecial[]) {
  held = next;
  listeners.forEach((listener) => listener());
}

const all = () => held;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const heldSpecials = {
  all,
  /** Kept, one per place and voucher. An answer that lands after its guest
   *  signed out keeps nothing. */
  hold(one: HeldSpecial) {
    if (one.guestId !== getSession().guestId) return;
    set([...held.filter((h) => h.placeId !== one.placeId || h.row.voucher !== one.row.voucher), one]);
  },
  /** The attempt ended: paid, failed, expired, closed, or never opened. */
  end(key: string) {
    if (held.some((h) => h.key === key)) set(held.filter((h) => h.key !== key));
  },
};

// Signed out, or another guest: nothing of theirs stays.
onSession(() => {
  const { guestId } = getSession();
  if (held.some((h) => h.guestId !== guestId)) set(held.filter((h) => h.guestId === guestId));
});

/** This guest's undecided Special purchases at a place. */
export function useHeldSpecials(placeId: string): HeldSpecial[] {
  const { guestId } = useSession();
  return useSyncExternalStore(subscribe, all, all).filter((h) => h.guestId === guestId && h.placeId === placeId);
}

/** The rows the Offers screen draws: the server's, with an undecided
 *  purchase's own row in its place (added when the server's list dropped it),
 *  so its card still opens the buy screen. Without a count: it is not known. */
export function withHeldRows(rows: SpecialOfferRow[], mine: readonly HeldSpecial[]): SpecialOfferRow[] {
  if (mine.length === 0) return rows;
  const kept = mine.map((h) => ({ ...h.row, left_count: null }));
  return [
    ...rows.map((r) => kept.find((k) => k.voucher === r.voucher) ?? r),
    ...kept.filter((k) => !rows.some((r) => r.voucher === k.voucher)),
  ];
}
