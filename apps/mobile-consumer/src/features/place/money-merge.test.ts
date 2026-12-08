import { mergeMoney } from "./money-merge";

// MESITA-6357 (money): the place screen's Offers tile reads the money read
// over the place row, and never says Off while the first answer is out.

const row = { sell: [] } as unknown as Parameters<typeof mergeMoney>[0];
const live = { sell: [{ id: "v" }] } as unknown as Parameters<typeof mergeMoney>[0];

test("a place that is not Mesita's keeps its row's money, never loading", () => {
  expect(mergeMoney(row, { enabled: false, pending: true, data: undefined })).toEqual({ money: row, loading: false });
});

test("while the first read is out, the row's money stands and Offers is loading", () => {
  expect(mergeMoney(row, { enabled: true, pending: true, data: undefined })).toEqual({ money: row, loading: true });
});

test("an answer of no offer wins over the row", () => {
  expect(mergeMoney(row, { enabled: true, pending: false, data: null })).toEqual({ money: undefined, loading: false });
});

test("a failed read after an answer keeps the answer", () => {
  // TanStack keeps data on a failed refetch; the merge reads data, not status.
  expect(mergeMoney(row, { enabled: true, pending: false, data: live })).toEqual({ money: live, loading: false });
});
