// THE STRIP'S "N NEW POSTS" (MESITA-5814, MESITA-5936): feed:all carries every
// place's likes, `{ kind: "feed", id: <place id> }`, and nothing else.

/** Does a feed:all like move the "N new posts" count (MESITA-5936)? The
 *  event names only its place. Without a point the feed has no circle and
 *  every like may show; with one, only a place the list already shows is
 *  surely inside it. */
export function countsAsNew(placeId: string | undefined, shown: { circle: boolean; ids: ReadonlySet<string> }): boolean {
  if (!placeId) return false;
  return !shown.circle || shown.ids.has(placeId.toLowerCase());
}
