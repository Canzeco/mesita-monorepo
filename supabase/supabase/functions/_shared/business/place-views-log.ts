// Business › Views' log page (business-place-views-log-list, MESITA-5448):
// the place_views_log rows shaped as events, a signed-out open as "Anonymous
// user" and, when the view carried one, its session code (MESITA-5524).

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

/** "Anonymous user · 4F2A91": the first six characters of the visitor's
 *  session id, so the owner can tell one visitor's opens from another's. */
export function anonymousName(anonymousId: string | null | undefined): string {
  const code = (anonymousId ?? "").replace(/-/g, "").slice(0, 6).toUpperCase();
  return code ? `${ANONYMOUS_PERSON.name} · ${code}` : ANONYMOUS_PERSON.name;
}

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

  // The session ids of this page's signed-out views (MESITA-5524), read from
  // the table: place_views_log keeps its shape.
  const anonymousAt = page.filter((row) => row.consumer_id == null).map((row) => row.created_at);
  const sessions = new Map<number, string>();
  if (anonymousAt.length > 0) {
    const { data: ids, error: idsError } = await admin
      .from("place_events")
      .select("created_at, anonymous_id")
      .eq("place_id", placeId)
      .is("consumer_id", null)
      .not("anonymous_id", "is", null)
      .gte("created_at", anonymousAt[anonymousAt.length - 1])
      .lte("created_at", anonymousAt[0]);
    if (idsError) return json({ ok: false, error: `place_events: ${idsError.message}` }, 500);
    for (const row of (ids ?? []) as Array<{ created_at: string; anonymous_id: string }>) {
      sessions.set(Date.parse(row.created_at), row.anonymous_id);
    }
  }
  const events = page.map((row) => {
    if (row.consumer_id == null) {
      return { kind: row.kind, at: row.created_at, customer: null, person: { ...ANONYMOUS_PERSON, name: anonymousName(sessions.get(Date.parse(row.created_at))) } };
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
