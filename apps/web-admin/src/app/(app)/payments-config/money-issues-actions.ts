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
export type MoneyIssues = { livemode: boolean; purchases: IssueRow[]; payments: IssueRow[]; findings: Finding[]; checks: CheckRun[] };

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string; spent_cents?: number };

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
  };
}

export async function retrySettle(kind: "purchase" | "payment", id: string): Promise<Result<{ outcome: string }>> {
  const r = await efInvoke<{ outcome?: string }>("admin-settle-retry", { kind, id });
  return r.ok ? { ok: true, outcome: r.data.outcome ?? "" } : { ok: false, error: r.error };
}

export async function refundIssue(kind: "purchase" | "payment", id: string): Promise<Result<{ status: string | null }>> {
  const r = await efInvoke<{ status?: string | null }>("admin-payment-refund", { kind, id });
  return r.ok ? { ok: true, status: r.data.status ?? null } : { ok: false, error: r.error };
}

export async function resolveIssue(kind: "purchase" | "payment" | "finding", id: string, note: string): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<Record<string, unknown>>("admin-money-issue-resolve", { subject_kind: kind, subject_id: id, note });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
