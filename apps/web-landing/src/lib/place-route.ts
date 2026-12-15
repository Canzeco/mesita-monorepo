// A place's one web address (MESITA-6431): /place/<slug or id> on
// mesita.ai, the address the phone shares too. Cut from the old guest web's
// place-route.ts (MESITA-6436); the place screen itself is J5 (MESITA-6437).

/** The place's address on the web, `/place/<id or slug>`. */
export function placeHref(idOrSlug: string): string {
  return `/place/${encodeURIComponent(idOrSlug)}`;
}

/** A Mesita place's id, a UUID. A Google-only card's is "g:…": it has no
 *  Mesita row, so no Social activity, no counted view and no dots menu. */
export function isMesitaPlaceId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    id,
  );
}
