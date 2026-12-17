// THE LOADED PLACES, MATCHED AT ONCE (MESITA-6438). The bar matches the typed
// text against the names of the places the last consumer-places-list load
// already brought, ignoring accents and case, so they list before Google
// answers; the rest of the bar's rows come from consumer-places-suggest
// (use-suggest.ts, MESITA-7298).

/** Two characters start a filter, as the old bar's search did. */
export const MIN_QUERY = 2;

/** Lower case, no accents, single spaces: "Café  Ñandú" → "cafe nandu". */
function foldName(text: string): string {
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
