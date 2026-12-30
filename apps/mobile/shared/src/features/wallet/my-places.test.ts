import { cardNote, rowSlot } from "./my-places";

// A card's row has one place at its right for money: the credits the guest
// holds are never hidden by a note, and with none the note still shows
// (a purchase being confirmed, a refund on its way).
const quiet = { bill: false, confirming: false };
const place = { card_owed: false, pending_cents: 0, refund_cents: 0 };

test.each([
  ["a bill", cardNote(place, { bill: true, confirming: false })],
  ["a reward", cardNote({ ...place, card_owed: true }, quiet)],
  ["a purchase being confirmed", cardNote(place, { bill: false, confirming: true })],
  ["credits on the way", cardNote({ ...place, pending_cents: 500 }, quiet)],
  ["a refund", cardNote({ ...place, refund_cents: 500 }, quiet)],
])("a row keeps its credits beside %s, and says it alone with none", (_, note) => {
  expect(note).not.toBeNull();
  expect(rowSlot(12000, note)).toEqual({ cents: 12000, note });
  expect(rowSlot(0, note)).toEqual({ cents: null, note });
});

test("no note: the credits, or nothing", () => {
  expect(rowSlot(12000, null)).toEqual({ cents: 12000, note: null });
  expect(rowSlot(0, null)).toBeNull();
});

// MESITA-8079: money. A card says a bonus still to land in its own pill, so
// the one note must be the refund: behind the bonus it was never said, and the
// guest did not learn that money is coming back to them.
test("a refund on its way is the note, also with a bonus still to land", () => {
  expect(cardNote({ ...place, pending_cents: 500, refund_cents: 20000 }, quiet)).toMatchObject({ key: "pay.wallet.note.refund", cents: 20000 });
});
