// Business › Views' log page (business-place-views-log-list, MESITA-5448):
// the place_views_log rows shaped as events, a signed-out open as "Anonymous
// user" and, when the view carried one, its session code (MESITA-5524, read
// from the same row).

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
function anonymousName(anonymousId: string | null | undefined): string {
  const code = (anonymousId ?? "").replace(/-/g, "").slice(0, 6).toUpperCase();
  return code ? `${ANONYMOUS_PERSON.name} · ${code}` : ANONYMOUS_PERSON.name;
}

/** The cursor after a page: the last row's `created_at|kind|event id`, one
 *  opaque string the client sends back as `before`. Events that share a
 *  timestamp keep their order, so none is lost at a page boundary (MESITA-6168). */
export function encodeCursor(row: { created_at: string; kind: string; event_id: number }): string {
  return `${row.created_at}|${row.kind}|${row.event_id}`;
}

/** The cursor back as RPC arguments; null when it is not one. A bare timestamp
 *  (a client from before the compound cursor) pages by time alone. */
export function decodeCursor(before: unknown): { at: string; kind: string | null; id: number | null } | null {
  if (typeof before !== "string") return null;
  const [at, kind, id, ...rest] = before.split("|");
  if (Number.isNaN(Date.parse(at)) || rest.length > 0) return null;
  if (kind === undefined) return { at, kind: null, id: null };
  const n = Number(id);
  if (!/^(viewed|saved|shared)$/.test(kind) || !Number.isSafeInteger(n)) return null;
  return { at, kind, id: n };
}

/** The two pages over the log (MESITA-7262): Views is opens, Likes is
 *  likes; a share is only counted, on Views (MESITA-7272). A caller that names neither (an older phone build) gets it all. */
const LIST_KINDS = { views: ["viewed"], likes: ["saved"] } as const;
export type ViewsList = keyof typeof LIST_KINDS;
export const isViewsList = (v: unknown): v is ViewsList => v === "views" || v === "likes";

/** One page of the log, newest first; `next` is the cursor for the page after. */
export async function listPlaceViewsLog(
  admin: SupabaseClient,
  viewerId: string,
  input: { placeId: string; before: unknown; customer: unknown; since?: Date | null; list?: ViewsList | null },
): Promise<Response> {
  const { placeId, before, customer } = input;
  const since = input.since ?? null;
  const cursor = decodeCursor(before);
  const { data, error } = await admin.rpc("place_views_log", {
    p_place_id: placeId,
    p_before: cursor?.at ?? null,
    p_before_kind: cursor?.kind ?? null,
    p_before_id: cursor?.id ?? null,
    p_limit: PAGE + 1,
    p_customer: customer ?? null,
    ...(input.list ? { p_kinds: LIST_KINDS[input.list] } : {}),
  });
  if (error) return json({ ok: false, error: `place_views_log: ${error.message}` }, 500);

  const rows = (data ?? []) as Array<
    Omit<ActivityRow, "consumer_id"> & { consumer_id: string | null; customer?: string | null; anonymous_id: string | null; event_id: number }
  >;
  // MESITA-6754: newest first, so the first row older than the period ends the log.
  const all = rows.slice(0, PAGE);
  const page = since ? all.filter((r) => Date.parse(r.created_at) >= since.getTime()) : all;
  const cut = page.length < all.length;

  const events = page.map((row) => {
    if (row.consumer_id == null) {
      return { kind: row.kind, at: row.created_at, customer: null, person: { ...ANONYMOUS_PERSON, name: anonymousName(row.anonymous_id) } };
    }
    const { name, avatarUrl, handle, followers, instagram } = toPerson({ ...row, consumer_id: row.consumer_id }, viewerId);
    return {
      kind: row.kind,
      at: row.created_at,
      customer: row.customer ?? null,
      person: { name, avatarUrl, handle, followers, instagram },
    };
  });
  return json({ ok: true, events, next: !cut && rows.length > PAGE ? encodeCursor(page[page.length - 1]) : null });
}
