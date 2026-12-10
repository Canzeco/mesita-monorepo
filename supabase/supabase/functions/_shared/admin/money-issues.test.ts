import { assertEquals } from "jsr:@std/assert@1";
import { creditStillOwed, findingState, retryDecision, spentShortfall } from "./money-issues.ts";

const NOW = Date.parse("2026-12-02T12:00:00Z");

Deno.test("findingState: a failed check never clears a finding", () => {
  // The latest OK run is older than the finding's last sighting: still open.
  assertEquals(findingState({ last_seen_at: "2026-12-02T09:00:00Z" }, "2026-12-01T09:00:00Z", false, NOW), "open");
  // No successful run yet at all: open.
  assertEquals(findingState({ last_seen_at: "2026-12-01T09:00:00Z" }, null, false, NOW), "open");
  // A later successful run did not see it: cleared, then old after 7 days.
  assertEquals(findingState({ last_seen_at: "2026-12-01T09:00:00Z" }, "2026-12-02T09:00:00Z", false, NOW), "cleared");
  assertEquals(findingState({ last_seen_at: "2026-11-20T09:00:00Z" }, "2026-12-02T09:00:00Z", false, NOW), "old");
  // Resolved wins.
  assertEquals(findingState({ last_seen_at: "2026-12-02T09:00:00Z" }, null, true, NOW), "resolved");
});

Deno.test("spent credit: refund refused when part of the purchase's credit is gone", () => {
  const owed = creditStillOwed([
    { kind: "voucher", amount_cents: 100000 },
    { kind: "bonus", amount_cents: 15000 },
    { kind: "spend", amount_cents: -40000 }, // spends are not the purchase's own
  ]);
  assertEquals(owed, 115000);
  assertEquals(spentShortfall(owed, { available_cents: 75000, pending_cents: 0 }), 40000);
  assertEquals(spentShortfall(owed, { available_cents: 100000, pending_cents: 15000 }), 0);
  // MESITA-6602: credit an accepted bill holds counts as spent.
  assertEquals(spentShortfall(owed, { available_cents: 100000, pending_cents: 15000 }, 100000), 100000);
  assertEquals(spentShortfall(owed, { available_cents: 100000, pending_cents: 15000 }, 200000), 115000);
  // A partial reversal already applied lowers what is owed.
  assertEquals(creditStillOwed([{ kind: "voucher", amount_cents: 100000 }, { kind: "reversal", amount_cents: -100000 }]), 0);
});

Deno.test("retryDecision: which rows Retry settle may touch", () => {
  assertEquals(retryDecision({ status: "open", paid_at: null, uncovered_cents: 0 }), { ok: true, reopen: false });
  assertEquals(retryDecision({ status: "needs_review", paid_at: null, uncovered_cents: 0 }), { ok: true, reopen: true });
  assertEquals(retryDecision({ status: "needs_review", paid_at: "2026-12-01T00:00:00Z", uncovered_cents: 500 }), {
    ok: false, code: "status_not_retryable", status: "needs_review",
  });
  assertEquals(retryDecision({ status: "paid", paid_at: "2026-12-01T00:00:00Z", uncovered_cents: 0 }), {
    ok: false, code: "status_not_retryable", status: "paid",
  });
});
