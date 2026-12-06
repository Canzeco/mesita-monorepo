"use server";

import type { ActionResult } from "@/lib/action-result";
import type { AdminAppFeedback, AdminPlaceReport } from "@/components/reports/types";
import { efInvoke } from "@/lib/supabase-ef";

/** Where a capped list stops (MESITA-6000): the EF's cap and the oldest
 *  row it returned. Null when every row came back. */
export type FeedbackCut = { cap: number; oldest: string | null } | null;

export type ListFeedbackResult = ActionResult<{
  reports: AdminPlaceReport[];
  cut: FeedbackCut;
}>;

export type ListAppFeedbackResult = ActionResult<{
  feedback: AdminAppFeedback[];
  cut: FeedbackCut;
}>;

type Capped = { capped?: boolean; cap?: number; oldest?: string | null };

const cutOf = (d: Capped, rows: number): FeedbackCut =>
  d.capped === true
    ? { cap: typeof d.cap === "number" ? d.cap : rows, oldest: typeof d.oldest === "string" ? d.oldest : null }
    : null;

/** Every guest report across places, newest first (admin-web-list-place-
 *  reports with `all`, MESITA-3024). Read-only. */
export async function listFeedback(): Promise<ListFeedbackResult> {
  const r = await efInvoke<{ reports?: AdminPlaceReport[] } & Capped>(
    "admin-place-reports-list",
    { all: true },
  );
  if (!r.ok) return { ok: false, error: r.error };
  const reports = r.data.reports ?? [];
  return { ok: true, reports, cut: cutOf(r.data, reports.length) };
}

/** Every guest's feedback about the app itself, newest first
 *  (admin-app-feedback-list, MESITA-3029). Read-only. */
export async function listAppFeedback(): Promise<ListAppFeedbackResult> {
  const r = await efInvoke<{ feedback?: AdminAppFeedback[] } & Capped>(
    "admin-app-feedback-list",
    {},
  );
  if (!r.ok) return { ok: false, error: r.error };
  const feedback = r.data.feedback ?? [];
  return { ok: true, feedback, cut: cutOf(r.data, feedback.length) };
}
