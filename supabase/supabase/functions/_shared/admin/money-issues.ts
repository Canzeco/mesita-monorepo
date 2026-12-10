// MESITA-5413: Admin › Money issues — the pure rules behind the page and its
// actions, kept here so they are tested without a database.
//
//   STUCK_MS            a row still opening/open after this is "stuck"
//   findingState        open / cleared / resolved for one reconcile finding
//   creditStillOwed     how much of a purchase's credit the guest still holds
//   spentShortfall      how much of that credit the guest already spent
//   retryDecision       whether Retry settle may run on a row, and how

export const STUCK_MS = 30 * 60 * 1000;
export const CLEARED_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type FindingState = "open" | "cleared" | "resolved" | "old";

/** A finding is open while the latest successful run of its check still saw
 *  it; cleared once a later successful run did not (shown for 7 days); never
 *  "cleared" by a run that failed. Resolved wins over both. */
export function findingState(
  f: { last_seen_at: string },
  lastOkRunAt: string | null,
  resolved: boolean,
  nowMs: number,
): FindingState {
  if (resolved) return "resolved";
  if (!lastOkRunAt || Date.parse(f.last_seen_at) >= Date.parse(lastOkRunAt)) return "open";
  return nowMs - Date.parse(f.last_seen_at) <= CLEARED_WINDOW_MS ? "cleared" : "old";
}

/** Credit a purchase put on the guest's ledger and has not reversed yet:
 *  its prepay/voucher/bonus entries plus its (negative) reversals. */
export function creditStillOwed(entries: readonly { kind: string; amount_cents: number }[]): number {
  let owed = 0;
  for (const e of entries) {
    if (e.kind === "prepay" || e.kind === "voucher" || e.kind === "bonus" || e.kind === "reversal") owed += e.amount_cents;
  }
  return Math.max(0, owed);
}

/** How much of that credit is already gone: what is owed beyond what the guest
 *  holds at the place (available + pending) less what open or opening bills
 *  hold (MESITA-6602: a held bill is a spend the waiter can still close, so
 *  that credit is not the guest's to hand back). 0 when it is all still there. */
export function spentShortfall(
  owedCents: number,
  balance: { available_cents: number; pending_cents: number },
  billHeldCents = 0,
): number {
  return Math.max(0, owedCents - Math.max(0, balance.available_cents + balance.pending_cents - Math.max(0, billHeldCents)));
}

export type RetryRow = { status: string; paid_at: string | null; uncovered_cents: number | null };
export type RetryDecision = { ok: true; reopen: boolean } | { ok: false; code: "status_not_retryable"; status: string };

/** Retry settle runs on opening/open as they are, and on a needs_review row
 *  only when the settle cron gave up on it (never paid, nothing uncovered) —
 *  that row is reopened first. A needs_review row left by a refund shortfall
 *  is fixed with Mark resolved, not by settling again. */
export function retryDecision(row: RetryRow): RetryDecision {
  if (row.status === "opening" || row.status === "open") return { ok: true, reopen: false };
  if (row.status === "needs_review" && !row.paid_at && (row.uncovered_cents ?? 0) === 0) return { ok: true, reopen: true };
  return { ok: false, code: "status_not_retryable", status: row.status };
}
