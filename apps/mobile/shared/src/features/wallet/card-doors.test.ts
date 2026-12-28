import { DEFAULT_CARD_COLOR } from "@/generated/shared/lib/card-colors";
import type { LoyaltyCard } from "./api";
import { cardDoors } from "./card-doors";

const card: LoyaltyCard = {
  placeId: "p1", name: "Sample Taqueria", photo: null, color: DEFAULT_CARD_COLOR, currency: "mxn",
  balanceCents: 50_000, availableCents: 50_000, pendingCents: 0, spendableCents: 50_000,
  sells: true, gone: false, pinned: false, lockedCents: 0, refundIds: [], notRecovered: false, entries: [],
};
const on = { buy: true, pay_bill: true, gift: true };
const none = { buy: false, pay: false, gift: false, giftBlocked: null };

test("a place that left Mesita offers no Buy, Pay or Gift, whatever its row says", () => {
  expect(cardDoors({ card: { ...card, gone: true }, own: on, canSend: true, takesBids: true })).toEqual(none);
});

test("a card whose credit is all locked offers no Buy, Pay or Gift", () => {
  const locked = { ...card, availableCents: 0, spendableCents: 0, lockedCents: 50_000 };
  expect(cardDoors({ card: locked, own: on, canSend: true, takesBids: true })).toEqual(none);
});

test("the server's row decides each door, and a gift waits for landed credit", () => {
  expect(cardDoors({ card, own: on, canSend: true, takesBids: false })).toEqual({ buy: true, pay: true, gift: true, giftBlocked: null });
  expect(cardDoors({ card, own: { buy: false, pay_bill: false, gift: false }, canSend: true, takesBids: false })).toEqual(none);
  const landing = { ...card, availableCents: 0, spendableCents: 0, pendingCents: 50_000 };
  expect(cardDoors({ card: landing, own: on, canSend: true, takesBids: false })).toMatchObject({ gift: false, giftBlocked: "pay.gift.pending" });
});
