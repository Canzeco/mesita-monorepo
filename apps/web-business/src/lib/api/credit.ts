"use server";

// Payments › Credit lines: request, accept, withdraw, and the decision seen.
// The lines themselves arrive on the Payments read (lib/api/payments.ts).
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { ConsoleLanguage } from "@/i18n/languages";
import type { CreditLineView } from "@/lib/credit-lines";
import type { AnswerValue } from "@/lib/credit-questionnaire";

/** MESITA-5409: sends (signs) a credit line request. Idempotent on
 *  requestId. A refusal keeps the server's code and its extra fields
 *  (rate_changed carries fx_rate, fx_date and local_cents; terms_changed
 *  the current terms_version). */
export async function requestCreditLine(
  placeId: string,
  requestId: string,
  usdCents: number,
  fxDate: string | null,
  /** MESITA-5849: the version of the terms text the dialog showed; the
   *  server stores the line only at that version (terms_changed otherwise). */
  termsVersion: string,
  /** MESITA-5646: the questionnaire's answers by question key; null only
   *  when the server sent no questions. */
  questionnaire: Record<string, AnswerValue> | null = null,
  /** MESITA-5955: the console's language; a refused answer reads in it. */
  lang: ConsoleLanguage = "en",
): Promise<{ ok: true; data: CreditLineView } | { ok: false; error: string; code: string | null; extra: Record<string, unknown> | null }> {
  const r = await efInvoke<{ line: CreditLineView }>("business-credit-line-request", {
    place_id: placeId, request_id: requestId, usd_cents: usdCents, fx_date: fxDate, terms_version: termsVersion,
    ...(questionnaire ? { questionnaire } : {}),
    lang,
  });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, extra: r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : null };
  return { ok: true, data: r.data.line };
}

/** MESITA-6751: the owner accepts a line Mesita approved, at the rate date
 *  and terms version the dialog showed; the line is live from then. */
export async function acceptCreditLine(
  placeId: string,
  lineId: string,
  fxDate: string | null,
  termsVersion: string,
): Promise<{ ok: true; data: CreditLineView } | { ok: false; error: string; code: string | null; extra: Record<string, unknown> | null }> {
  const r = await efInvoke<{ line: CreditLineView }>("business-credit-line-accept", {
    place_id: placeId, line_id: lineId, fx_date: fxDate, terms_version: termsVersion,
  });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, extra: r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : null };
  return { ok: true, data: r.data.line };
}

/** MESITA-5409: withdraws a request still waiting for Mesita. */
export async function withdrawCreditLine(placeId: string, lineId: string): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-credit-line-withdraw", { place_id: placeId, line_id: lineId });
  if (!r.ok) return fail(r);
  return { ok: true, data: true };
}

/** MESITA-5737: the page showed Mesita's decision on this line; it is read
 *  now on every device. Mesita staff on a place they do not run stamp
 *  nothing (the server answers ok). */
export async function markCreditDecisionSeen(placeId: string, lineId: string): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-credit-line-seen", { place_id: placeId, line_id: lineId });
  if (!r.ok) return fail(r);
  return { ok: true, data: true };
}
