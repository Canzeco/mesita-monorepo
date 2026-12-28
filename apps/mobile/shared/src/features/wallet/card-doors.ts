import { onlyLocked, type LoyaltyCard } from "./api";
import { giftAction } from "./gifts";
import type { MyPlace } from "./my-places";

/** WHAT A PLACE'S CARD OFFERS NOW (MESITA-8095, MESITA-8099): Buy Credits, Pay
 *  Bill and Gift Credits, each on only where the server says so (`own`, the
 *  guest's own row there; without it, what the wallet read says). A place that
 *  left Mesita, or one whose credit is all locked, offers none of the three:
 *  no money moves there. `giftBlocked`: the catalog key of why a gift waits. */
export function cardDoors({ card, own, canSend, takesBids }: {
  card: LoyaltyCard;
  own: Pick<MyPlace, "buy" | "pay_bill" | "gift"> | null;
  canSend: boolean;
  /** The place takes a bid now: Bid is a choice of its Buy Credits page. */
  takesBids: boolean;
}): { buy: boolean; pay: boolean; gift: boolean; giftBlocked: string | null } {
  if (card.gone || onlyLocked(card)) return { buy: false, pay: false, gift: false, giftBlocked: null };
  const gift = giftAction(canSend, card);
  return {
    buy: (own ? own.buy : card.sells) || takesBids,
    pay: own ? own.pay_bill : true,
    // A gift needs the place to take gifts and credit that has landed here.
    gift: gift === "open" && (own ? own.gift : true),
    giftBlocked: gift && gift !== "open" ? gift.blocked : null,
  };
}
