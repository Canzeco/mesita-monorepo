// Business › Views' log page (business-web-list-place-views-log, MESITA-5448):
// the place_views_log rows shaped as events, a signed-out open as "Anonymous user".

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type ActivityRow, toPerson } from "../social/place-activity.ts";

const PAGE = 30;
const ANONYMOUS_PERSON = {
  name: "Anonymous user",
  avatarUrl: null,
  handle: null,
  followers: 0,
  instagram: false,
} as const;

/** One page of the log, newest first; `next` is the cursor for the page after. */
export async function listPlaceViewsLog(
  admin: SupabaseClient,
  viewerId: string,
  input: { placeId: string; before: unknown; customer: unknown },
): Promise<Response> {
  const { placeId, before, customer } = input;
  const { data, error } = await admin.rpc("place_views_log", {
    p_place_id: placeId,
    p_before: typeof before === "string" ? before : null,
    p_limit: PAGE + 1,
    p_customer: customer ?? null,
  });
  if (error) return json({ ok: false, error: `place_views_log: ${error.message}` }, 500);

  const rows = (data ?? []) as Array<Omit<ActivityRow, "consumer_id"> & { consumer_id: string | null; customer?: string | null }>;
  const page = rows.slice(0, PAGE);
  const events = page.map((row) => {
    if (row.consumer_id == null) {
      return { kind: row.kind, at: row.created_at, customer: null, person: ANONYMOUS_PERSON };
    }
    const { name, avatarUrl, handle, followers, instagram } = toPerson({ ...row, consumer_id: row.consumer_id }, viewerId);
    return {
      kind: row.kind,
      at: row.created_at,
      customer: row.customer ?? null,
      person: { name, avatarUrl, handle, followers, instagram },
    };
  });
  return json({ ok: true, events, next: rows.length > PAGE ? page[page.length - 1].created_at : null });
}
