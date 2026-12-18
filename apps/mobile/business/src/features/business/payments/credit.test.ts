// Money (MESITA-6382, MESITA-7407, the twin of web-business
// credit-lines.test.ts): what a place is offered while a balance limit request
// waits, and the steps' locks.
import { creditLineCase, type CreditLineView } from "./credit";
import { onboardSteps } from "./onboarding";

const t = (key: string) => key;
const line = (over: Partial<CreditLineView>): CreditLineView =>
  ({ id: "l1", seq: null, state: "pending", kind: "signed", usd_cents: 100000, currency: "MXN", local_cents: 1800000, signed_at: "2026-12-01T00:00:00Z", decision_note: null, decided_at: null, ...over }) as CreditLineView;
const base = { limit: { limit_cents: 0, outstanding_cents: 0, fee_bps: null }, catalog: null, currency: "MXN", agreementSigned: true, formatDay: () => "1 Dec", t };

test("a waiting request offers Withdraw only, never Request beside it", () => {
  expect(creditLineCase({ ...base, lines: [line({})] })).toMatchObject({ state: { label: "Pending" }, action: "withdraw" });
});

test("an approved limit waiting for Stripe offers nothing and never reads Live", () => {
  expect(creditLineCase({ ...base, lines: [line({ state: "approved" })] })).toMatchObject({ state: { label: "Approved" }, action: "none" });
});

test("the terms open Stripe and the request together", () => {
  const o = { stripe_ready: false, credit_account_signed: true, has_approved_line: false, ever_approved_line: false };
  expect(onboardSteps(o, [])).toMatchObject({ account: "done", stripe: "open", request: "open", approval: "locked" });
  expect(onboardSteps({ ...o, credit_account_signed: false }, [])).toMatchObject({ account: "open", stripe: "locked", request: "locked" });
});
