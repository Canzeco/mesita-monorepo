import { DEFAULT_CARD_COLOR } from "@/generated/shared/lib/card-colors";

import { toWallet, walletQuery, type WalletRead } from "./api";
import { myPlacesQuery, type MyPlace } from "./my-places";

// MESITA-8097: money. A colour the server does not send, or one this app does
// not know, is drawn pink; it never makes a place read as gone, or the whole
// wallet as failed.
let mockAnswer: unknown;
jest.mock("@/lib/edge", () => ({
  ...jest.requireActual("@/lib/edge"),
  callEdge: (_name: string, _body: unknown, schema: { parse: (raw: unknown) => unknown }) => Promise.resolve(schema.parse(mockAnswer)),
}));

const without = {};
const unknown = { card_color: "none of the eight" };

test.each([["no colour", without], ["an unknown colour", unknown]])("with %s the place and its money are read, in pink", async (_, color) => {
  mockAnswer = { checkout_copy: null, balances: [{ place_id: "p", place: { id: "p", name: "Koli", ...color }, currency: "mxn", available_cents: 500 }] };
  const [card] = toWallet((await walletQuery((read) => read).queryFn({})) as WalletRead).cards;
  expect(card).toMatchObject({ name: "Koli", gone: false, availableCents: 500, color: DEFAULT_CARD_COLOR });

  mockAnswer = { places: [{ place_id: "p", currency: "mxn", credits_cents: 500, spendable_cents: 500, pending_cents: 0, refund_cents: 0, ...color }] };
  const [mine] = (await myPlacesQuery.queryFn({})) as MyPlace[];
  expect(mine).toMatchObject({ credits_cents: 500, card_color: DEFAULT_CARD_COLOR });
});
