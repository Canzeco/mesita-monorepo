// Activity › Feedback's app feedback list, served by admin-web-list-app-feedback
// (MESITA-3029; moved out of its index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";

const ROW_CAP = 500;
// `.in()` travels in the GET query string; look up names in slices.
const LOOKUP_CHUNK = 100;

type FeedbackRow = { id: string; consumer_id: string; note: string; created_at: string };
type GuestRow = { id: string; first_name: string | null; code: string | null };

export async function listAppFeedback(admin: SupabaseClient): Promise<Response> {
  const { data, error } = await admin
    .from("app_feedback")
    .select("id, consumer_id, note, created_at")
    .order("created_at", { ascending: false })
    .order("id")
    .limit(ROW_CAP + 1);
  if (error) {
    console.error("[admin-web-list-app-feedback] feedback_read", error.message);
    return json({ ok: false, error: `feedback_read: ${error.message}` }, 500);
  }
  const all = (data ?? []) as FeedbackRow[];
  const capped = all.length > ROW_CAP;
  const rows = all.slice(0, ROW_CAP);

  const guests = new Map<string, GuestRow>();
  const ids = [...new Set(rows.map((r) => r.consumer_id))];
  for (let i = 0; i < ids.length; i += LOOKUP_CHUNK) {
    const g = await admin
      .from("consumers")
      .select("id, first_name, code")
      .in("id", ids.slice(i, i + LOOKUP_CHUNK));
    if (g.error) {
      console.error("[admin-web-list-app-feedback] guests_read", g.error.message);
      return json({ ok: false, error: `guests_read: ${g.error.message}` }, 500);
    }
    for (const row of (g.data ?? []) as GuestRow[]) guests.set(row.id, row);
  }

  return json({
    ok: true,
    capped,
    feedback: rows.map((r) => {
      const guest = guests.get(r.consumer_id);
      return {
        id: r.id,
        consumer_id: r.consumer_id,
        first_name: guest?.first_name?.trim() || null,
        member_number: guest?.code ?? null,
        note: r.note,
        created_at: r.created_at,
      };
    }),
  });
}
