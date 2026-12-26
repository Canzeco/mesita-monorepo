// Reports (MESITA-7148): what a guest or a place tells Mesita that a person
// has to answer, each with its category, on Admin › Reports. A report changes
// nothing by itself. The one writer of public.reports outside
// admin_close_place (SQL), which answers a place's closed reports when staff
// close it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { EMAIL_RE } from "../core/input.ts";

export const REPORT_CATEGORIES = [
  "place_closed",
  "place_problem",
  "credits_not_accepted",
  "person_reported",
  "guest_reported_by_business",
  "feedback",
  // MESITA-7445: a message from mesita.ai's Contact form.
  "contact",
  // MESITA-7547: a message from mesita.ai/investors' form.
  "investor",
] as const;
type ReportCategory = (typeof REPORT_CATEGORIES)[number];

/** Characters of a report's note, after trimming. */
export const REPORT_NOTE_MAX = 1000;
/** Reports one person may send in an hour, every category together. */
const HOURLY_CAP = 20;

/** A name on the Contact or Investors form, after trimming. */
export const CONTACT_NAME_MAX = 120;

/** An address Mesita can answer: one @, a dot after it, no spaces, 254 at most. */
export function isContactEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value);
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
  if (!error) await tellOwner(admin, report);
  return { ok: true };
}

/** The two reports that are a signal about a place (MESITA-7658). */
const SIGNAL_OF: Partial<Record<ReportCategory, PlaceSignal>> = { place_closed: "closed", credits_not_accepted: "credits" };
export type PlaceSignal = "closed" | "credits";

/** After a guest's report that a place closed or refused their credit: the
 *  database tells the place's owner once when the reports reach the threshold
 *  (place_signal_notice), and only while the flag place_signal_notice is on.
 *  The report is stored either way; this never fails it. */
async function tellOwner(admin: SupabaseClient, report: NewReport): Promise<void> {
  const signal = SIGNAL_OF[report.category];
  if (!signal || report.sender !== "guest" || !report.place_id) return;
  try {
    const { error } = await admin.rpc("place_signal_notice", { p_place_id: report.place_id, p_signal: signal });
    if (error) console.error(`[reports] place_signal_notice: ${error.message}`);
  } catch (err) {
    console.error(`[reports] place_signal_notice: ${errorMessage(err)}`);
  }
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

/** Staff checked: the place takes its guests' credit. Every waiting report
 *  that it refused credit is answered with the note; answers how many. The
 *  place does not change. */
export async function resolveCreditsReports(
  admin: SupabaseClient,
  adminId: string,
  placeId: string,
  note: string,
): Promise<{ ok: true; dismissed: number } | { ok: false; detail: string }> {
  const { data, error } = await admin
    .from("reports")
    .update({ resolved_at: new Date().toISOString(), resolved_by: adminId, resolution_note: note })
    .eq("place_id", placeId)
    .eq("category", "credits_not_accepted")
    .is("resolved_at", null)
    .select("id");
  return error ? { ok: false, detail: error.message } : { ok: true, dismissed: (data ?? []).length };
}
