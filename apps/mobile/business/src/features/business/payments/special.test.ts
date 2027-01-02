// Money (MESITA-7726, the twin of web-business lib/special.test.ts): what a
// place reads about Mesita Capital on the phone is the server's, and nothing
// while its flag is off (no `special`).
import { readSpecialPayments } from "./special";

const BLOCK = {
  capacity: { limit_cents: 4_000_000, used_cents: 1_926_666, currency: "mxn" },
  lines: [{ id: "l1", seq: 1, kind: "signed", state: "live", local_cents: 4_000_000, usd_cents: 200_000, currency: "MXN", signed_at: "2026-12-01T12:00:00Z" }],
  catalog: null,
  decision: { line_id: "l9", decision: "rejected", usd_cents: 500_000, local_cents: 10_000_000, currency: "mxn", note: " " },
};

test("Mesita Capital reads as the server sent it, and is null while the flag is off", () => {
  const special = readSpecialPayments(BLOCK)!;
  expect(special.capacity).toEqual({ limit_cents: 4_000_000, used_cents: 1_926_666, currency: "MXN" });
  expect(special.decision).toEqual({ lineId: "l9", decision: "rejected", usdCents: 500_000, localCents: 10_000_000, currency: "MXN", note: null });
  expect(readSpecialPayments(undefined)).toBeNull();
});
