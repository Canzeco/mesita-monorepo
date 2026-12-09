// TYPING FILTERS THE LOADED PLACES (MESITA-6438). The old guest web sent every
// query to consumer-places-suggest, a paid Google request; the anonymous gate
// keeps that function quiet for a visitor (anonymous-gate.ts), and this page
// never calls it at all. The bar instead matches the typed text against the
// names of the places the last consumer-places-list load already brought,
// ignoring accents and case. Nothing leaves the browser.
//
// The loaded set is capped by the operator, so a miss means "not on this map",
// never "not on Mesita": the empty line says so, and says nothing about totals.

/** Two characters start a filter, as the old bar's search did. */
export const MIN_QUERY = 2;

/** Lower case, no accents, single spaces: "Café  Ñandú" → "cafe nandu". */
export function foldName(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** The loaded places whose name holds every word typed, in the load's order
 *  (best first, the server's), a name that starts with the text first. */
export function filterByName<T extends { name: string }>(places: readonly T[], query: string): T[] {
  const folded = foldName(query);
  if (folded.length < MIN_QUERY) return [];
  const words = folded.split(" ");
  const starts: T[] = [];
  const holds: T[] = [];
  for (const place of places) {
    const name = foldName(place.name ?? "");
    if (!words.every((w) => name.includes(w))) continue;
    (name.startsWith(folded) ? starts : holds).push(place);
  }
  return [...starts, ...holds];
}
