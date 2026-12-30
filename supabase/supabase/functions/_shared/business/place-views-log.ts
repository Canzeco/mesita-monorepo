// Business › Views' log page (business-place-views-log-list, MESITA-5448):
// the place_views_page rows shaped as events, a signed-out open as "Anonymous
// user" and, when the view carried one, its session code (MESITA-5524, read
// from the same row).
//
// A PRIVATE ROW (MESITA-8185) is a member who is not Public: "A private user"
// and the day, built from the kind and the day alone. The SQL sends nothing
// else of it, puts it after its day's other rows, and only once that UTC day is
// over. A row that does not say it is public is shown as private.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type ActivityRow, PRIVATE_NAME, toPerson } from "../social/place-activity.ts";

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

/** Where a page ended: after an event, or after `read` private rows of a day.
 *  Both are only what the reader has on screen (and an event's own number). */
export type LogCursor =
  | { at: string; kind: string | null; id: number | null }
  | { at: string; privateRead: number };

/** The most private rows of one day a cursor counts. */
const PRIVATE_READ_MAX = 100_000;

type LogRow = Omit<ActivityRow, "consumer_id"> & {
  consumer_id: string | null;
  private?: boolean | null;
  customer?: string | null;
  anonymous_id: string | null;
  event_id: number | null;
};

/** Fails closed: only a row the SQL calls public may name anyone. */
const isPrivate = (row: LogRow): boolean => row.private !== false;

const utcDay = (at: string): string => new Date(at).toISOString().slice(0, 10);

/** The cursor after a page, one opaque string the client sends back as
 *  `before`: the last row's `created_at|kind|event id`, so events that share a
 *  timestamp keep their order and none is lost at a page boundary
 *  (MESITA-6168); or, after a private row, `day|private|how many of that day's
 *  private rows were read`, this page's and the ones before it. */
export function encodeCursor(page: readonly LogRow[], from: LogCursor | null): string {
  const last = page[page.length - 1];
  if (!isPrivate(last)) return `${last.created_at}|${last.kind}|${last.event_id}`;
  const day = utcDay(last.created_at);
  const here = page.filter((r) => isPrivate(r) && utcDay(r.created_at) === day).length;
  const before = from && "privateRead" in from && utcDay(from.at) === day ? from.privateRead : 0;
  return `${day}|private|${before + here}`;
}

/** The cursor back; null when it is not one. A bare timestamp (a client from
 *  before the compound cursor) pages by time alone. */
export function decodeCursor(before: unknown): LogCursor | null {
  if (typeof before !== "string") return null;
  const [at, kind, id, ...rest] = before.split("|");
  if (Number.isNaN(Date.parse(at)) || rest.length > 0) return null;
  if (kind === undefined) return { at, kind: null, id: null };
  if (!/^\d+$/.test(id ?? "")) return null;
  const n = Number(id);
  if (kind === "private") {
    return /^\d{4}-\d{2}-\d{2}$/.test(at) && n >= 1 && n <= PRIVATE_READ_MAX ? { at: `${at}T00:00:00Z`, privateRead: n } : null;
  }
  if (!/^(viewed|saved|shared)$/.test(kind) || !Number.isSafeInteger(n)) return null;
  return { at, kind, id: n };
}

/** The two pages over the log (MESITA-7262): Views is opens, Likes is
 *  likes; a share is only counted, on Views (MESITA-7272). A caller that names
 *  neither (a phone build from before) gets Opens, never a mix: a private open
 *  beside a private like would be one person's (MESITA-8185). */
const LIST_KIND = { views: "viewed", likes: "saved" } as const;
export type ViewsList = keyof typeof LIST_KIND;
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
  const kind = LIST_KIND[input.list ?? "views"];
  const { data, error } = await admin.rpc("place_views_page", {
    p_place_id: placeId,
    p_kind: kind,
    p_limit: PAGE + 1,
    ...(cursor
      ? "privateRead" in cursor
        ? { p_before: cursor.at, p_before_private: cursor.privateRead }
        : { p_before: cursor.at, p_before_id: cursor.kind === kind ? cursor.id : null }
      : {}),
    p_customer: customer ?? null,
  });
  if (error) return json({ ok: false, error: `place_views_page: ${error.message}` }, 500);

  const rows = (data ?? []) as LogRow[];
  // MESITA-6754: newest first by what each row shows, so the first row older
  // than the period ends the log. A private row is as old as its day's start:
  // it leaves the period at a midnight, never at its own minute.
  const all = rows.slice(0, PAGE);
  const page = since ? all.filter((r) => Date.parse(r.created_at) >= since.getTime()) : all;
  const cut = page.length < all.length;

  const events = page.map((row) => {
    if (isPrivate(row)) {
      const day = utcDay(row.created_at);
      return {
        kind: row.kind,
        // Noon, for a build that prints `at` in the place's time: the start of
        // the UTC day is the day before in Mexico. Newer ones print `day`.
        at: `${day}T12:00:00.000Z`,
        day,
        private: true,
        customer: null,
        person: { ...ANONYMOUS_PERSON, name: PRIVATE_NAME },
      };
    }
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
  return json({ ok: true, events, next: !cut && rows.length > PAGE ? encodeCursor(page, cursor) : null });
}
