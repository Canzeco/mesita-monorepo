"use server";

// Payouts (MESITA-7133): thin wrappers over admin-payouts-get,
// admin-payouts-pay and admin-payout-cancel. Types mirror
// supabase/functions/_shared/admin/payouts-list.ts and payouts-pay.ts.

import { efInvoke } from "@/lib/supabase-ef";

// Referral payouts left the console (MESITA-7269); the function still knows the page.
export type PayoutsPage = "refunds";
export type PayoutSection = "ready" | "needs_bank" | "clearing" | "on_hold" | "waiting" | "not_recovered" | "on_its_way" | "problem" | "paid";

export type PayoutItem = {
  key: string;
  stands: PayoutSection;
  consumer_id: string | null;
  name: string;
  code: string | null;
  amount_cents: number;
  currency: string;
  owed_back_cents: number;
  at: string | null;
  why: string | null;
  can: Array<"pay" | "cancel">;
  payout_id: string | null;
  refund_id: string | null;
  account: { id: string; number: number; place_id: string; place_name: string; ended_at: string } | null;
};

export type PayoutsData = {
  page: PayoutsPage;
  test_mode: boolean;
  money: { open: true; available_usd_cents: number | null } | { open: false; why: "not_available" | "stripe_off" | "not_set_up" };
  ready: { currency: string; people: number; cents: number }[];
  needs_usd_cents: number | null;
  rate_date: string | null;
  short_usd_cents: number | null;
  paid_count: number;
  rows: PayoutItem[];
};

/** One press of Pay on one row, as admin-payouts-pay takes it. */
export type PayPress = { request_id: string; expected_cents: number } & ({ refund_id: string } | { consumer_id: string; currency: string });

export type PayResult = {
  request_id: string;
  ok: boolean;
  code: string | null;
  amount_cents: number | null;
  payout_id: string | null;
  failure_code: string | null;
  payable_at: string | null;
};

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export async function getPayouts(page: PayoutsPage): Promise<Result<{ data: PayoutsData }>> {
  const r = await efInvoke<PayoutsData>("admin-payouts-get", { page });
  return r.ok ? { ok: true, data: r.data } : { ok: false, error: r.error };
}

/** `refused`: the server answered no before it paid any row. */
export async function payRows(page: PayoutsPage, rows: PayPress[]): Promise<{ ok: true; results: PayResult[] } | { ok: false; refused: boolean; error: string }> {
  const r = await efInvoke<{ results: PayResult[] }>("admin-payouts-pay", { page, rows });
  if (r.ok) return { ok: true, results: r.data.results };
  return { ok: false, refused: r.status >= 400 && r.status < 500, error: r.error };
}

export async function cancelPayout(payoutId: string): Promise<Result<object>> {
  const r = await efInvoke("admin-payout-cancel", { payout_id: payoutId });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
