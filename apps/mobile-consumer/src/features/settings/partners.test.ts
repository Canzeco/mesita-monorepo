import { purchaseSchema, summaryRows } from "./partners";

// The Payouts summary shows money (MESITA-6341): each row must add up from
// what the server sent, per currency, with refunds and netting told apart.

const row = (over: Partial<Parameters<typeof summaryRows>[0][number]>) => ({
  commission_cents: 0,
  taken_back_cents: 0,
  netted_cents: 0,
  currency: "mxn",
  status: "pending" as const,
  ...over,
});

test("two currencies, whatever their case, never sum together", () => {
  const rows = summaryRows(
    [
      row({ commission_cents: 270_000, status: "transferred" }),
      row({ commission_cents: 100_000, currency: "MXN" }),
      row({ commission_cents: 29_970, currency: "usd" }),
    ],
    [{ amount_cents: 270_000, currency: "MXN" }],
  );
  expect(rows).toEqual([
    { currency: "MXN", earned: 370_000, pending: 100_000, sent: 270_000, takenBack: 0, netted: 0 },
    { currency: "USD", earned: 29_970, pending: 29_970, sent: 0, takenBack: 0, netted: 0 },
  ]);
});

test("a part refund on a sent row: earned is what is kept, sent is what was moved", () => {
  // 2,700 was sent; a refund took 900 back, so the server's commission is 1,800.
  const [mxn] = summaryRows(
    [row({ commission_cents: 180_000, taken_back_cents: 90_000, status: "transferred" })],
    [{ amount_cents: 270_000, currency: "mxn" }],
  );
  expect(mxn).toEqual({ currency: "MXN", earned: 180_000, pending: 0, sent: 270_000, takenBack: 90_000, netted: 0 });
});

test("a full reversal of a sent row earns nothing and still shows what was moved", () => {
  const [mxn] = summaryRows(
    [row({ commission_cents: 0, taken_back_cents: 270_000, status: "reversed" })],
    [{ amount_cents: 270_000, currency: "mxn" }],
  );
  expect(mxn).toEqual({ currency: "MXN", earned: 0, pending: 0, sent: 270_000, takenBack: 270_000, netted: 0 });
});

test("a commission netted against money owed: earned in full, less sent, the rest kept", () => {
  const [mxn] = summaryRows(
    [row({ commission_cents: 270_000, netted_cents: 90_000, status: "transferred" })],
    [{ amount_cents: 180_000, currency: "mxn" }],
  );
  expect(mxn).toEqual({ currency: "MXN", earned: 270_000, pending: 0, sent: 180_000, takenBack: 0, netted: 90_000 });
});

test("the payouts list unread: sent is unknown, never zero", () => {
  expect(summaryRows([row({ commission_cents: 100 })], null)[0]?.sent).toBeNull();
});

test("a purchase without the refund and netting fields reads 0 for both", () => {
  const p = purchaseSchema.parse({ id: "p", amount_paid_cents: 900_000, commission_cents: 270_000, currency: "mxn", status: "pending" });
  expect([p.taken_back_cents, p.netted_cents]).toEqual([0, 0]);
});
