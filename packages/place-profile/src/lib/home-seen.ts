// Home's seen memory (MESITA-4459; shared with the phone since MESITA-5170).
// Pure rules only: each client keeps the counts in its own storage (the web
// in localStorage, the phone in its `plain` store, both under
// HOME_SEEN_KEY) and nothing is ever sent to the server to keep.
//
// A Home rank sends `seen` = the places this guest has been shown at least
// once, most recently shown first, with `seenV: 2`; the server puts them after
// unseen places in the first-screen pool, so a reload brings new places.
// "Shown" = the first SEEN_SHOWN cards of page 1, counted once per reload.

/** The storage key on both clients. */
export const HOME_SEEN_KEY = "mesita.home-seen.v1";
/** The `seenV` a rank sends with a "shown at least once" list. */
export const SEEN_V = 2;
/** How many cards of page 1 count as shown (what a phone shows unscrolled). */
export const SEEN_SHOWN = 5;
/** How many ids the store keeps; the least recently shown drop first. */
export const SEEN_STORE_CAP = 200;
/** How many ids a rank sends (the server reads at most 40). */
export const SEEN_SEND_CAP = 40;
/** Builds before MESITA-5170 sent only ids shown this many times. */
export const SEEN_OFTEN = 3;

export type SeenCounts = Record<string, number>;

/** Count one more showing. A shown id moves to the most recent end; past the
 *  cap the least recently shown ids drop first. */
export function bumpSeen(prev: Readonly<SeenCounts>, ids: readonly string[]): SeenCounts {
  const next: SeenCounts = { ...prev };
  for (const id of ids) {
    if (!id) continue;
    const n = (next[id] ?? 0) + 1;
    delete next[id];
    next[id] = n;
  }
  const keys = Object.keys(next);
  if (keys.length > SEEN_STORE_CAP) {
    for (const id of keys.slice(0, keys.length - SEEN_STORE_CAP)) delete next[id];
  }
  return next;
}

/** The ids to send with `seenV: 2`: shown at least once, most recent first. */
export function recentSeen(counts: Readonly<SeenCounts>): string[] {
  return Object.keys(counts).reverse().slice(0, SEEN_SEND_CAP);
}

/** The ids shown at least SEEN_OFTEN times, most-shown first, capped (the
 *  list builds before MESITA-5170 sent). */
export function oftenSeen(counts: Readonly<SeenCounts>): string[] {
  return Object.entries(counts)
    .filter(([, n]) => n >= SEEN_OFTEN)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, SEEN_SEND_CAP)
    .map(([id]) => id);
}

/** Stored counts from any JSON value; anything malformed reads as none. */
export function parseSeenCounts(raw: unknown): SeenCounts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: SeenCounts = {};
  for (const [id, n] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof n === "number" && n > 0) out[id] = n;
  }
  return out;
}
