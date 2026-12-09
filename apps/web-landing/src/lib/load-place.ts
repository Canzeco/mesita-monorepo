import { cache } from "react";
import { redirect } from "next/navigation";
import type { PlaceDetail } from "@mesita/place-profile";
import { placeRowToDetail } from "@mesita/place-profile/map";

import { EFError, invokeEF } from "@/lib/api/_invoke";
import { serverSupabase } from "@/lib/supabase/server";

// ONE PLACE READ FOR EVERY PLACE ROUTE (MESITA-6437, from the old guest web's
// lib/load-place.ts, lib/place-route.ts and lib/safe-decode.ts). The page,
// its right-column twin, Contact, Menu and the link card each read the place
// here: an id that is no place address goes Home; a place that is gone goes
// Home and says so (`?gone=<id>`, components/guest/place/PlaceGoneNotice).
// The read runs on the server with the publishable key and no cookie: the
// visitor is always anonymous.

/** A route param is the visitor's text: a stray "%" ("%zz") makes
 *  decodeURIComponent throw, which would be a 500 (MESITA-6080). This returns
 *  the raw text instead, so the read asks for an id that matches nothing. */
export function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

// Every word that is (or was) a route segment, so a place slug can never mint
// an address that collides with one.
const RESERVED_PLACE_SEGMENTS = new Set([
  "discover",
  "explore",
  "swipe",
  "scroll",
  "feed",
  "catalog",
  "chat",
  "favs",
  "map",
  "search",
  "add",
  "saved",
  "place",
  "places",
  "google",
  "open",
]);

/** The place's address on the web, `/place/<id or slug>`. */
export function placeHref(idOrSlug: string): string {
  return `/place/${encodeURIComponent(idOrSlug)}`;
}

/** The address an id or slug names, or null when it is no place address
 *  (empty, or a reserved route word). */
export function toCanonicalPlaceHrefOrNull(idOrSlug: string): string | null {
  const normalized = idOrSlug.trim().toLowerCase();
  if (!normalized || RESERVED_PLACE_SEGMENTS.has(normalized)) return null;
  return placeHref(idOrSlug.trim());
}

/** One place, by uuid or slug (consumer-place-get, OPEN to a visitor and
 *  verify_jwt=false). ONLY A 404 IS A GONE PLACE: it returns null. Any other
 *  failure (a 500, the network) throws to the place's error screen, so a
 *  blip never reads as a deleted place. */
export async function fetchPlaceDetail(idOrSlug: string): Promise<PlaceDetail | null> {
  try {
    const { place, tags } = await invokeEF<{
      place: Record<string, unknown>;
      tags?: Parameters<typeof placeRowToDetail>[1];
    }>(serverSupabase(), "consumer-place-get", { id: idOrSlug }, "Place not found");
    return placeRowToDetail(place, tags);
  } catch (err) {
    if (err instanceof EFError && err.status === 404) return null;
    throw err;
  }
}

/** One read per request: the page and its link-preview tags
 *  (generateMetadata) share it. Null for no place address or a 404; a failed
 *  read throws to place/error.tsx. */
export const readPlaceOnce = cache(async (rawId: string): Promise<PlaceDetail | null> => {
  const id = safeDecode(rawId).trim();
  return toCanonicalPlaceHrefOrNull(id) ? fetchPlaceDetail(id) : null;
});

/** The place an /place/<id> address names, or a redirect Home: `/` for an id
 *  that is no place address, `/?gone=<id>` for a place that is gone. */
export async function loadPlaceOrLeave(rawId: string): Promise<PlaceDetail> {
  const id = safeDecode(rawId).trim();
  if (!toCanonicalPlaceHrefOrNull(id)) redirect("/");
  const place = await readPlaceOnce(rawId);
  if (!place) redirect(`/?${new URLSearchParams({ gone: id }).toString()}`);
  return place;
}
