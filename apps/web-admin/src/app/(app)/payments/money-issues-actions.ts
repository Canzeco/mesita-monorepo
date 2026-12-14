"use server";

// Admin › Offers' Money issues card (MESITA-5413; on Offers since
// MESITA-5706). The four EFs stay staff only (requireAdminRequest).

import { efInvoke } from "@/lib/supabase-ef";

export type IssueRow = {
  id: string;
  place_id: string;
  place_name: string;
  consumer_id: string | null;
  amount_cents: number;
  bonus_cents?: number;
  refunded_cents: number;
  uncovered_cents: number | null;
  currency: string;
  status: string;
  voucher?: string | null;
  stripe_payment_intent_id: string | null;
  stripe_error: string | null;
  settle_tries: number;
  dispute_status?: string | null;
  paid_at: string | null;
  created_at: string;
};
export type Finding = {
  id: string;
  check_key: string;
  subject_kind: string;
  subject_id: string;
  detail: Record<string, unknown>;
  /** The currency of the purchase or payment the finding is about. */
  currency?: string | null;
  first_seen_at: string;
  last_seen_at: string;
  state: "open" | "cleared";
};
export type CheckRun = { check_key: string; ran_at: string; ok: boolean; found: number; error: string | null };
export type MoneyIssues = { livemode: boolean; purchases: IssueRow[]; payments: IssueRow[]; findings: Finding[]; checks: CheckRun[]; /** More open issues exist than are listed. */ capped: boolean };

/** A refused fix keeps the server's own facts (MESITA-6016): its `code`, and
 *  for a refund the credit already spent (`spent_cents` in `currency`) or
 *  Stripe's own code (`stripe_code`), so the card can show them. */
type Result<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string; code?: string | null; spent_cents?: number; currency?: string; stripe_code?: string | null };

export async function listMoneyIssues(): Promise<Result<MoneyIssues>> {
  const r = await efInvoke<Partial<MoneyIssues>>("admin-money-issues-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    livemode: r.data.livemode ?? false,
    purchases: r.data.purchases ?? [],
    payments: r.data.payments ?? [],
    findings: r.data.findings ?? [],
    checks: r.data.checks ?? [],
    capped: r.data.capped === true,
  };
}

export async function retrySettle(kind: "purchase" | "payment", id: string): Promise<Result<{ outcome: string }>> {
  const r = await efInvoke<{ outcome?: string }>("admin-settle-retry", { kind, id });
  return r.ok ? { ok: true, outcome: r.data.outcome ?? "" } : { ok: false, error: r.error };
}

export async function refundIssue(kind: "purchase" | "payment", id: string): Promise<Result<{ status: string | null }>> {
  const r = await efInvoke<{ status?: string | null }>("admin-payment-refund", { kind, id });
  if (r.ok) return { ok: true, status: r.data.status ?? null };
  // 409 credit_spent carries spent_cents and currency; 502 refund_failed carries stripe_code.
  const b = (r.data && typeof r.data === "object" ? r.data : {}) as Record<string, unknown>;
  return {
    ok: false,
    error: r.error,
    code: r.code,
    ...(typeof b.spent_cents === "number" && Number.isFinite(b.spent_cents) ? { spent_cents: b.spent_cents } : {}),
    ...(typeof b.currency === "string" && b.currency ? { currency: b.currency } : {}),
    ...(typeof b.stripe_code === "string" && b.stripe_code ? { stripe_code: b.stripe_code } : {}),
  };
}

export async function resolveIssue(kind: "purchase" | "payment" | "finding", id: string, note: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<Record<string, unknown>>("admin-money-issue-resolve", { subject_kind: kind, subject_id: id, note });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
