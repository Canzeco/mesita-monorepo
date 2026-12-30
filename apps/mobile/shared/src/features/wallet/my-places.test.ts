import { cardNote } from "./my-places";

const quiet = { bill: false, confirming: false };
const place = { pending_cents: 0, refund_cents: 0 };

// MESITA-8079: money. A card says a bonus still to land in its own pill, so
// the one note must be the refund: behind the bonus it was never said, and the
// guest did not learn that money is coming back to them.
test("a refund on its way is the note, also with a bonus still to land", () => {
  expect(cardNote({ ...place, pending_cents: 500, refund_cents: 20000 }, quiet)).toMatchObject({ key: "pay.wallet.note.refund", cents: 20000 });
});
