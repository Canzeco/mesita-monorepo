// The pure half of Monitor's live lists (MESITA-5806): how a re-read merges
// into what the owner already sees, and the mark a new row wears. No
// "use client" here, so a server component can read the class too.

export type Paged<R> = { rows: R[]; next: unknown };

/**
 * The page a list shows after the server sent `fresh` as its new first page,
 * when it showed `shown`, whose first `firstCount` rows were the last first
 * page. Rows of `fresh` come first, in its order; when the owner had loaded
 * Older, the rows of `shown` it does not hold follow. `added` names the rows
 * `shown` did not have. Pure.
 */
export function mergeLivePage<R, P extends Paged<R>>(
  shown: P,
  fresh: P,
  key: (row: R) => string,
  firstCount: number,
): { page: P; added: string[] } {
  const had = new Set(shown.rows.map(key));
  const now = new Set(fresh.rows.map(key));
  // With Older loaded, every row shown that the new first page does not hold
  // stays below it (one a new row pushed off the first page included), and
  // the Older cursor stays theirs. Without, the new first page is the list.
  const older = shown.rows.length > firstCount ? shown.rows.filter((r) => !now.has(key(r))) : [];
  const added = fresh.rows.map(key).filter((k) => !had.has(k));
  return {
    page: { ...fresh, rows: [...fresh.rows, ...older], next: older.length > 0 ? shown.next : fresh.next },
    added,
  };
}

/** The mark a new row wears for a moment; opaque, so a sticky cell wears it too. */
export const FRESH_ROW = "bg-[color-mix(in_oklab,var(--primary)_10%,var(--card))] transition-colors duration-700";
