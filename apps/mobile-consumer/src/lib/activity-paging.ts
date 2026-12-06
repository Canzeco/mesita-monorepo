// SOCIAL'S PAGING, BOTH FEEDS (MESITA-5994): Home › Social and a place's
// Social tab read consumer-activity-list page by page the same way, so the
// cursor lives here, below both features.

/** Where Social's next page starts (MESITA-5994, the web's activity.ts):
 *  the server's `before` (a time for a member; the word "more" for a guest
 *  who is signed out, which the server ignores) and `shown`, how many events
 *  are already held. A signed-out visitor is paged by `shown` alone, so
 *  without it every Show more read the first page again. */
export type ActivityCursor = { before?: string; shown: number };

/** The first page: nothing held yet. */
export const FIRST_ACTIVITY_PAGE: ActivityCursor = { shown: 0 };

/** The body's paging part: `before` when there is one, `shown` once
 *  anything is held. */
export function pagingBody(cursor: ActivityCursor): { before?: string; shown?: number } {
  return { ...(cursor.before ? { before: cursor.before } : {}), ...(cursor.shown > 0 ? { shown: cursor.shown } : {}) };
}

/** The cursor after a page of `count` events whose `next` the server sent. */
export function nextCursor(cursor: ActivityCursor, next: string | null, count: number): ActivityCursor | null {
  return next ? { before: next, shown: cursor.shown + count } : null;
}
