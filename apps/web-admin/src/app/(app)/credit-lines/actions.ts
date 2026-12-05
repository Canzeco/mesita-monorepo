"use server";

// Manage › Credit lines (MESITA-5409). Types mirror
// supabase/functions/_shared/business/credit-lines.ts and admin_credit_lines.

import { efInvoke } from "@/lib/supabase-ef";

export type AdminCreditLine = {
  id: string;
  place_id: string;
  place_name: string;
  usd_cents: number | null;
  currency: string;
  local_cents: number;
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: "ecb" | "identity" | "legacy" | "manual";
  fee_min_bps: number;
  fee_max_bps: number;
  fee_bps: number;
  terms_version: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  signed_at: string;
  signed_by_email: string | null;
  decided_at: string | null;
  decision_note: string | null;
  ended_at: string | null;
  end_note: string | null;
  place_currency: string;
  stripe_charging: boolean;
  limit_cents: number | null;
  outstanding_cents: number;
  place_created_at: string;
  sales_30d_cents: number;
  refunds_90d: number;
  disputes_90d: number;
  /** MESITA-5598: the request's questionnaire as it was asked and answered,
   *  frozen with the signed terms; null on a line sent without one. */
  questionnaire: CreditLineAnswer[] | null;
  /** MESITA-5690: who decided the line (approved, rejected, granted or
   *  withdrew it) and who ended it; null when the account is gone or the line
   *  was decided before anyone was stored. */
  decided_by_email?: string | null;
  ended_by_email?: string | null;
  /** MESITA-5690: the line's row in place_credit_line_chain; null on a line
   *  that is not live (pending, rejected, withdrawn, ended). */
  used_cents?: number | null;
  remaining_cents?: number | null;
};

/** One stored answer (`StoredAnswer` in _shared/business/credit-questionnaire.ts):
 *  the question's label as it was asked, the value, and the value as read. */
export type CreditLineAnswer = { key: string; label: string; value: string | number | boolean; display: string };

export type AdminCreditPlace = {
  place_id: string;
  place_name: string;
  currency: string;
  limit_cents: number | null;
  outstanding_cents: number;
};

export type CreditLinesData = {
  test_mode: boolean;
  pending: { count: number; oldest_signed_at: string | null };
  lines: AdminCreditLine[];
  places: AdminCreditPlace[];
};

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string | null };

export async function listCreditLines(): Promise<Result<CreditLinesData>> {
  const r = await efInvoke<Partial<CreditLinesData>>("admin-credit-lines-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    test_mode: r.data.test_mode ?? false,
    pending: r.data.pending ?? { count: 0, oldest_signed_at: null },
    lines: r.data.lines ?? [],
    places: r.data.places ?? [],
  };
}

export type LimitMove = { limit_before_cents: number; limit_after_cents: number };

export async function decideCreditLine(
  lineId: string,
  action: "approve" | "reject" | "end",
  note: string | null,
): Promise<Result<LimitMove>> {
  const r = await efInvoke<LimitMove>("admin-credit-line-decide", { line_id: lineId, action, note });
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error, code: r.code };
}

export async function grantCreditLine(placeId: string, localCents: number, note: string): Promise<Result<LimitMove>> {
  const r = await efInvoke<LimitMove>("admin-credit-line-grant", { place_id: placeId, local_cents: localCents, note });
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error, code: r.code };
}
