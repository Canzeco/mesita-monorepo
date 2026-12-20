"use server";

// Revisions › Reports (MESITA-7148): a thin wrapper over admin-reports-list.
// Types mirror the SQL function admin_reports.

import { efInvoke } from "@/lib/supabase-ef";

export type ReportCategory = "place_closed" | "place_problem" | "credits_not_accepted" | "person_reported" | "guest_reported_by_business" | "feedback" | "contact" | "investor";

export type ReportPerson = { id: string; name: string | null; code: string | null; phone: string | null; deleted: boolean };

export type Report = {
  id: string;
  category: ReportCategory;
  created_at: string;
  reason: string | null;
  note: string | null;
  sender: "guest" | "business" | "visitor";
  /** The consumer who sent it; null when a place did. */
  guest: ReportPerson | null;
  /** Who sent it for the place; null once the account is gone. */
  member_email: string | null;
  /** A visitor of mesita.ai who wrote on its Contact form (MESITA-7445). */
  contact: { name: string | null; email: string } | null;
  place: { id: string; name: string | null } | null;
  /** The consumer it is about. */
  reported: ReportPerson | null;
  ticket_type: string | null;
  ticket_id: string | null;
};

type ReportCursor = { created_at: string; id: string };
export type ReportsPage = { reports: Report[]; next: ReportCursor | null };

export async function listReports(before: ReportCursor | null = null): Promise<({ ok: true } & ReportsPage) | { ok: false; error: string }> {
  const r = await efInvoke<Partial<ReportsPage>>("admin-reports-list", { before });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, reports: r.data.reports ?? [], next: r.data.next ?? null };
}
