// MESITA-5888 (money, data loss): a money finding stays on Admin › Money
// issues until it is really fixed, and only in its own Stripe mode. An
// unresolved fee finding nothing touches again still lists past 30 days; a
// resolved one does not; a test-mode finding never lists on the live page.
// What a recurrence does to a resolved finding is SQL's (pgTAP:
// wallet_note_finding.test.sql).

import { assertEquals } from "jsr:@std/assert@1";
import { type FakeOp, fakeAdmin, type FakeResult } from "../testing/fake-admin.ts";
import { findingModeFilter, listMoneyIssues } from "./money-issues-list.ts";

const DAY = 24 * 60 * 60 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

type Finding = { id: string; check_key: string; subject_kind: string; subject_id: string; detail: unknown; first_seen_at: string; last_seen_at: string; livemode: boolean | null };

const FINDINGS: Finding[] = [
  { id: "f-old-open", check_key: "fee_returned_failed", subject_kind: "purchase", subject_id: "p-1", detail: {}, first_seen_at: ago(45), last_seen_at: ago(45), livemode: false },
  { id: "f-old-done", check_key: "fee_returned_failed", subject_kind: "purchase", subject_id: "p-2", detail: {}, first_seen_at: ago(50), last_seen_at: ago(50), livemode: false },
  { id: "f-live", check_key: "fee_currency_mismatch", subject_kind: "purchase", subject_id: "p-3", detail: {}, first_seen_at: ago(1), last_seen_at: ago(1), livemode: true },
  { id: "f-any", check_key: "negative_balance", subject_kind: "consumer", subject_id: "c-1", detail: {}, first_seen_at: ago(2), last_seen_at: ago(2), livemode: null },
];

/** The findings read as Postgres answers it: the mode filter the list sends,
 *  applied to the rows; no other bound. */
function world() {
  const findingReads: FakeOp[] = [];
  const table = (op: FakeOp): FakeResult => {
    if (op.table === "wallet_reconcile_findings") {
      findingReads.push(op);
      const live = op.filters.or === findingModeFilter(true);
      const test = op.filters.or === findingModeFilter(false);
      return { data: FINDINGS.filter((f) => f.livemode === null || (live && f.livemode) || (test && f.livemode === false)) };
    }
    if (op.table === "wallet_money_issue_resolutions") {
      const ids = (op.filters["subject_id:in"] ?? []) as string[];
      return { data: op.filters.subject_kind === "finding" && ids.includes("f-old-done") ? [{ subject_id: "f-old-done" }] : [] };
    }
    return { data: [] };
  };
  return { admin: fakeAdmin({ table }), findingReads };
}

Deno.test("money issues: an unresolved finding older than 30 days still lists, a resolved one does not, and a finding of the other Stripe mode never lists", async () => {
  const w = world();
  const res = await listMoneyIssues(w.admin.client);
  const body = await res.json();
  assertEquals(body.ok, true);
  // PAYMENTS_STRIPE_MODE is not live in the tests: the test page.
  assertEquals(body.livemode, false);
  assertEquals(body.findings.map((f: { id: string }) => f.id).sort(), ["f-any", "f-old-open"]);
  // No age bound on the read: only the mode.
  const read = w.findingReads[0];
  assertEquals(Object.keys(read.filters), ["or"]);
  assertEquals(read.filters.or, "livemode.eq.false,livemode.is.null");
});
