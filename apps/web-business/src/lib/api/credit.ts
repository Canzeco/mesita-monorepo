"use server";

// Commerce › Balance limit: request, withdraw, and the decision seen. The
// requests themselves arrive on the Payments read (lib/api/payments.ts).
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { CreditLineView } from "@/lib/credit-lines";

/** MESITA-7407: asks for a balance limit, `usdCents` being the new total.
 *  Sending accepts the terms shown. Idempotent on requestId. A refusal keeps
 *  the server's code and its extra fields (terms_changed names the current
 *  terms_version, size_locked the size to hold first). */
export async function requestCreditLine(
  placeId: string,
  requestId: string,
  usdCents: number,
  /** MESITA-5849: the version of the terms text the dialog showed; the
   *  server stores the request only at that version (terms_changed otherwise). */
  termsVersion: string,
  /** MESITA-7726: Future Sales capacity; absent is the balance limit, and the
   *  body then names no kind, as it always did. */
  kind?: "special",
): Promise<{ ok: true; data: CreditLineView } | { ok: false; error: string; code: string | null; extra: Record<string, unknown> | null }> {
  const r = await efInvoke<{ line: CreditLineView }>("business-credit-line-request", {
    place_id: placeId, request_id: requestId, usd_cents: usdCents, terms_version: termsVersion, ...(kind ? { kind } : {}),
  });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, extra: r.data && typeof r.data === "object" ? (r.data as Record<string, unknown>) : null };
  return { ok: true, data: r.data.line };
}

/** MESITA-5409: withdraws a request still waiting for Mesita. */
export async function withdrawCreditLine(placeId: string, lineId: string, kind?: "special"): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-credit-line-withdraw", { place_id: placeId, line_id: lineId, ...(kind ? { kind } : {}) });
  if (!r.ok) return fail(r);
  return { ok: true, data: true };
}

/** MESITA-5737: the page showed Mesita's decision on this line; it is read
 *  now on every device. Mesita staff on a place they do not run stamp
 *  nothing (the server answers ok). */
export async function markCreditDecisionSeen(placeId: string, lineId: string, kind?: "special"): Promise<Result<true>> {
  const r = await efInvoke<Record<string, unknown>>("business-credit-line-seen", { place_id: placeId, line_id: lineId, ...(kind ? { kind } : {}) });
  if (!r.ok) return fail(r);
  return { ok: true, data: true };
}
