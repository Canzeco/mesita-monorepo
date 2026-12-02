import { cache } from "react";
import { redirect } from "next/navigation";
import { apiFetchPlaceDetail } from "@/lib/api/places";
import { rollHomePath } from "@/lib/consumer-route-contract";
import { toCanonicalPlaceHrefOrNull } from "@/lib/place-route";
import { createServerSupabase } from "@/lib/supabase/server";

// ONE PLACE READ FOR EVERY PLACE ROUTE (MESITA-3648). The full place page,
// its @modal panel twin and the Reserve page each copied these lines: an id
// that is no place address goes Home; a dead id (a reset-away row, a stale
// favorite, an old bookmark) goes Home and says so (<PlaceGoneNotice />).

/** One read per request: the page and its link-preview tags
 *  (generateMetadata, MESITA-4334) share it. Null for no place (a 404); a
 *  failed read throws to the route's error.tsx (MESITA-4917). */
export const readPlaceOnce = cache(async (id: string) =>
  toCanonicalPlaceHrefOrNull(id)
    ? apiFetchPlaceDetail(await createServerSupabase(), id)
    : null,
);

/** The place an /place/<id> address names, or a redirect Home. */
export async function loadPlaceOrLeave(id: string) {
  if (!toCanonicalPlaceHrefOrNull(id)) redirect(rollHomePath());
  const place = await readPlaceOnce(id);
  // Home rolls its tab, never Social, with the notice (MESITA-5436).
  if (!place) redirect(rollHomePath({ gone: id }));
  return place;
}
