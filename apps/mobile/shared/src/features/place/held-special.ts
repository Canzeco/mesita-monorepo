import { useSyncExternalStore } from "react";

import { getSession, onSession, useSession } from "@/features/auth";
import type { SpecialOfferRow } from "@/generated/shared/place-detail";

// A SPECIAL PURCHASE STILL UNDECIDED (MESITA-7727). An open purchase holds
// its own credit out of the advance and the guest's limit, so it can take its
// own row off the list: the last one reads sold out, or max_qty 0. What the
// guest agreed to is kept here, outside the screen, so Pay can finish or
// check that same purchase (pay/special-buy.ts nextBuy). In the app's memory
// only, and gone when the guest who paid signs out. It lives in this feature
// because the Offers screen reads it too, to lead back to the buy screen.

export type HeldSpecial = {
  guestId: string | null;
  placeId: string;
  /** The row the guest agreed to: its price, credit and bonus. */
  row: SpecialOfferRow;
  /** The buy screen's attempt key and its one request id. */
  key: string;
  requestId: string;
  /** The saved card it was sent with; null for Apple Pay or Google Pay. */
  cardId: string | null;
  /** Null while the buy's own answer is out, or was lost. */
  purchaseId: string | null;
  /** The card a resumed purchase charges, when the server named it. */
  charged: { brand: string; last4: string } | null;
  /** Sends of this request id whose outcome is unknown: out, or lost. */
  unanswered: number;
  /** The last send was refused while another is still unknown: the next one
   *  may carry another card or today's price, under the same request id. */
  unlocked: boolean;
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

const of = (requestId: string) => held.find((h) => h.requestId === requestId);

/** Changes a kept purchase. One that already ended stays ended: a late
 *  answer never brings it back. */
function change(requestId: string, to: Partial<HeldSpecial>) {
  if (of(requestId)) set(held.map((h) => (h.requestId === requestId ? { ...h, ...to } : h)));
}

export const heldSpecials = {
  all,
  of,
  /** Kept, one per place and voucher. An answer that lands after its guest
   *  signed out keeps nothing. */
  hold(one: HeldSpecial) {
    if (one.guestId !== getSession().guestId) return;
    set([...held.filter((h) => h.placeId !== one.placeId || h.row.voucher !== one.row.voucher), one]);
  },
  /** A buy by card leaves the phone: kept before its answer can be lost. */
  send(one: Omit<HeldSpecial, "purchaseId" | "charged" | "unanswered" | "unlocked">) {
    heldSpecials.hold({ ...one, purchaseId: null, charged: null, unanswered: (of(one.requestId)?.unanswered ?? 0) + 1, unlocked: false });
  },
  /** The server named the purchase: only its own status ends it now. */
  known(requestId: string, purchaseId: string, charged: HeldSpecial["charged"]) {
    change(requestId, { purchaseId, charged, unlocked: false });
  },
  /** One send ended with nothing opened by it. It is let go only when no
   *  other send of it is unknown; what is still kept is returned. */
  refused(requestId: string, unlock: boolean): HeldSpecial | undefined {
    const one = of(requestId);
    if (!one || one.purchaseId !== null) return one;
    if (one.unanswered <= 1) heldSpecials.end(requestId);
    else change(requestId, { unanswered: one.unanswered - 1, unlocked: unlock });
    return of(requestId);
  },
  /** The purchase ended: paid, failed, expired or closed. */
  end(requestId: string) {
    if (of(requestId)) set(held.filter((h) => h.requestId !== requestId));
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
 *  so its card still opens the buy screen. Without a count: it is not known.
 *  A refused one follows the server's list, as any refused buy does. */
export function withHeldRows(rows: SpecialOfferRow[], mine: readonly HeldSpecial[]): SpecialOfferRow[] {
  const kept = mine.filter((h) => !h.unlocked).map((h) => ({ ...h.row, left_count: null }));
  if (kept.length === 0) return rows;
  return [
    ...rows.map((r) => kept.find((k) => k.voucher === r.voucher) ?? r),
    ...kept.filter((k) => !rows.some((r) => r.voucher === k.voucher)),
  ];
}
