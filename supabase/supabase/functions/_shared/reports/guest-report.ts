// What a guest's "Credits not accepted" report is about (MESITA-7148): one of
// their own tickets, or a place.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isUuid } from "../places/place-id.ts";
import { readPlaces } from "../places/place-read.ts";
import { isPlaceDeleted } from "../places/place-state.ts";

/** The table each ticket a guest reports from lives in. */
const TICKET_TABLE = { visit: "pay_bills", voucher: "wallet_purchases" } as const;
type ReportTicket = keyof typeof TICKET_TABLE;

type Subject = { place_id: string; ticket_type: ReportTicket | null; ticket_id: string | null };
type SubjectResult = { ok: true; subject: Subject } | { ok: false; code: "bad_request" | "not_found" | "failed"; detail?: string };

/** The ticket names the place, and only its own guest can report from it; with
 *  no ticket, the place itself, unless it is deleted. */
export async function creditsReportSubject(
  admin: SupabaseClient,
  consumerId: string,
  body: Record<string, unknown>,
): Promise<SubjectResult> {
  const { ticket_type: type, ticket_id: id, place_id: placeId } = body;
  if (type != null || id != null) {
    if ((type !== "visit" && type !== "voucher") || !isUuid(id)) return { ok: false, code: "bad_request" };
    const { data, error } = await admin.from(TICKET_TABLE[type]).select("place_id").eq("id", id).eq("consumer_id", consumerId).maybeSingle();
    if (error) return { ok: false, code: "failed", detail: `${type}: ${error.message}` };
    const place = (data as { place_id: string | null } | null)?.place_id;
    return place ? { ok: true, subject: { place_id: place, ticket_type: type, ticket_id: id } } : { ok: false, code: "not_found" };
  }
  if (!isUuid(placeId)) return { ok: false, code: "bad_request" };
  const { data, error } = await readPlaces(admin, "id, state:status").eq("id", placeId).maybeSingle();
  if (error) return { ok: false, code: "failed", detail: `places: ${error.message}` };
  if (!data || isPlaceDeleted((data as unknown as { state: string }).state)) return { ok: false, code: "not_found" };
  return { ok: true, subject: { place_id: placeId, ticket_type: null, ticket_id: null } };
}
