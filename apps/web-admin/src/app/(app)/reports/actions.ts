"use server";

// Revisions › Reports (MESITA-7148): thin wrappers over admin-reports-list and
// admin-report-resolve. Types mirror the SQL function admin_reports.

import { efInvoke } from "@/lib/supabase-ef";

export type ReportCategory = "place_closed" | "place_problem" | "credits_not_accepted" | "person_reported" | "guest_reported_by_business" | "feedback" | "contact";
export type ReportStatus = "open" | "resolved";

export type ReportPerson = { id: string; name: string | null; code: string | null; phone: string | null; deleted: boolean };

export type Report = {
  id: string;
  category: ReportCategory;
  status: ReportStatus;
  created_at: string;
  reason: string | null;
  note: string | null;
  sender: "guest" | "business" | "visitor";
  /** The guest who sent it; null when a place did. */
  guest: ReportPerson | null;
  /** Who sent it for the place; null once the account is gone. */
  member_email: string | null;
  /** A visitor of mesita.ai who wrote on its Contact form (MESITA-7445). */
  contact: { name: string | null; email: string } | null;
  place: { id: string; name: string | null } | null;
  /** The guest it is about. */
  reported: ReportPerson | null;
  ticket_type: string | null;
  ticket_id: string | null;
  resolved_at: string | null;
  resolved_by_email: string | null;
  resolution: "closed" | "still_open" | null;
  resolution_note: string | null;
};

type ReportCursor = { created_at: string; id: string };
export type ReportsPage = { counts: Partial<Record<ReportCategory, number>>; reports: Report[]; next: ReportCursor | null };

export async function listReports(
  category: ReportCategory | null,
  status: ReportStatus,
  before: ReportCursor | null = null,
): Promise<({ ok: true } & ReportsPage) | { ok: false; error: string }> {
  const r = await efInvoke<Partial<ReportsPage>>("admin-reports-list", { category, status, before });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, counts: r.data.counts ?? {}, reports: r.data.reports ?? [], next: r.data.next ?? null };
}

export async function resolveReport(reportId: string, note: string): Promise<{ ok: true; resolved: number } | { ok: false; error: string }> {
  const r = await efInvoke<{ resolved?: number }>("admin-report-resolve", { report_id: reportId, note });
  return r.ok ? { ok: true, resolved: r.data.resolved ?? 1 } : { ok: false, error: r.error };
}
