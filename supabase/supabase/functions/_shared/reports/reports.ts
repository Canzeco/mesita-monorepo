// Reports (MESITA-7148): what a guest or a place tells Mesita that a person
// has to answer, each with its category, on Admin › Reports. A report changes
// nothing by itself. The one writer of public.reports outside
// admin_close_place (SQL), which answers a place's closed reports when staff
// close it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const REPORT_CATEGORIES = [
  "place_closed",
  "place_problem",
  "credits_not_accepted",
  "person_reported",
  "guest_reported_by_business",
  "feedback",
  // MESITA-7445: a message from mesita.ai's Contact form.
  "contact",
] as const;
type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** Characters of a report's note, after trimming. */
export const REPORT_NOTE_MAX = 1000;
/** Reports one person may send in an hour, every category together. */
const HOURLY_CAP = 20;

/** A name on the Contact form, after trimming. */
export const CONTACT_NAME_MAX = 120;

/** An address Mesita can answer: one @, a dot after it, no spaces, 254 at most. */
export function isContactEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Who sent it. A guest is `consumer_id`; someone who works the place,
 *  `member_id`; a visitor of mesita.ai has no account, only where to answer. */
type ReportSender =
  | { sender: "guest"; consumer_id: string }
  | { sender: "business"; member_id: string }
  | { sender: "visitor"; contact_email: string; contact_name: string | null };

type NewReport = ReportSender & {
  category: ReportCategory;
  place_id?: string | null;
  reported_id?: string | null;
  ticket_type?: "visit" | "voucher" | null;
  ticket_id?: string | null;
  reason?: string | null;
  note?: string | null;
};

type SendResult = { ok: true } | { ok: false; code: "too_many_reports" | "failed"; detail?: string };

/** Stores one report. An open report the table keeps once (a closed place by
 *  one guest; a person for one reason) answers ok and adds nothing. */
export async function sendReport(admin: SupabaseClient, report: NewReport, nowMs: number = Date.now()): Promise<SendResult> {
  // A visitor has no id to count by: its door takes a slot of
  // contact_messages_per_caller_hour before it gets here.
  if (report.sender === "visitor") return await insertReport(admin, report);
  const [column, id] = report.sender === "guest" ? ["consumer_id", report.consumer_id] : ["member_id", report.member_id];
  const recent = await admin
    .from("reports")
    .select("id", { count: "exact", head: true })
    .eq(column, id)
    .gte("created_at", new Date(nowMs - 60 * 60_000).toISOString());
  if (recent.error) return { ok: false, code: "failed", detail: `report_count: ${recent.error.message}` };
  if ((recent.count ?? 0) >= HOURLY_CAP) return { ok: false, code: "too_many_reports" };
  return await insertReport(admin, report);
}

async function insertReport(admin: SupabaseClient, report: NewReport): Promise<SendResult> {
  const { error } = await admin.from("reports").insert(report as Record<string, unknown>);
  if (error && error.code !== "23505") return { ok: false, code: "failed", detail: `insert: ${error.message}` };
  return { ok: true };
}

/** The 429 every sender answers past the cap. */
export const TOO_MANY_REPORTS = { ok: false, code: "too_many_reports", error: "Too many reports. Try again later." } as const;

/** Staff checked: the place is still open. Every open closed report of the
 *  place is answered at once; answers how many there were. */
export async function resolveStillOpen(
  admin: SupabaseClient,
  adminId: string,
  placeId: string,
  note: string | null = null,
): Promise<{ ok: true; dismissed: number } | { ok: false; detail: string }> {
  const { data, error } = await admin
    .from("reports")
    .update({ resolved_at: new Date().toISOString(), resolved_by: adminId, resolution: "still_open", resolution_note: note })
    .eq("place_id", placeId)
    .eq("category", "place_closed")
    .is("resolved_at", null)
    .select("id");
  return error ? { ok: false, detail: error.message } : { ok: true, dismissed: (data ?? []).length };
}

type ResolveResult = { ok: true; resolved: number } | { ok: false; code: "not_found" | "already_resolved" | "failed"; detail?: string };

/** Staff answered a report. A closed place's report answers as Closures'
 *  "Still open": every open one of that place, since the answer is the same. */
export async function resolveReport(admin: SupabaseClient, adminId: string, reportId: string, note: string): Promise<ResolveResult> {
  const read = await admin.from("reports").select("category, place_id, resolved_at").eq("id", reportId).maybeSingle();
  if (read.error) return { ok: false, code: "failed", detail: `read: ${read.error.message}` };
  const row = read.data as { category: ReportCategory; place_id: string | null; resolved_at: string | null } | null;
  if (!row) return { ok: false, code: "not_found" };
  if (row.resolved_at) return { ok: false, code: "already_resolved" };
  if (row.category === "place_closed" && row.place_id) {
    const res = await resolveStillOpen(admin, adminId, row.place_id, note);
    if (!res.ok) return { ok: false, code: "failed", detail: res.detail };
    return res.dismissed > 0 ? { ok: true, resolved: res.dismissed } : { ok: false, code: "already_resolved" };
  }
  const { data, error } = await admin
    .from("reports")
    .update({ resolved_at: new Date().toISOString(), resolved_by: adminId, resolution_note: note })
    .eq("id", reportId)
    .is("resolved_at", null)
    .select("id");
  if (error) return { ok: false, code: "failed", detail: `update: ${error.message}` };
  return (data ?? []).length > 0 ? { ok: true, resolved: 1 } : { ok: false, code: "already_resolved" };
}
