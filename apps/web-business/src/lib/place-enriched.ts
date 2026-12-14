// Enriched — an Enrich run completed on this place (MESITA-2154).
//
// The server states it: admin-places-search and admin-web-get-overview
// ship `enriched` from `_shared/places/place-state.ts` `isPlaceEnriched`, which reads
// `places.enriched_at`. This is the console's one reader — Status on the
// Admin tab and the Multiple Places "Enriched" fact both ask here.
//
// NOT the Crenup high-water: "N of 8, stopped at …" is the completeness
// meter, never the yes/no. And NOT `content_state`. Since MESITA-6926 Create
// runs the whole build, so a place whose build failed and fell back to the
// quick profile is the one that reads no. The fallback for a payload without
// the boolean is `enriched_at` alone.

export function isEnrichedPlace(place: {
  enriched?: unknown;
  enriched_at?: unknown;
}): boolean {
  if (typeof place.enriched === "boolean") return place.enriched;
  return typeof place.enriched_at === "string" && place.enriched_at.trim() !== "";
}
