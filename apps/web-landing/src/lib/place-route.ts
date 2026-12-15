// A place's one web address (MESITA-6431): /place/<slug or id> on
// mesita.ai, the address the phone shares too. Cut from the old guest web's
// place-route.ts (MESITA-6436); the place screen itself is J5 (MESITA-6437).

export const PLACE_HOST = "https://mesita.ai";

export function placeHref(idOrSlug: string): string {
  return `/place/${encodeURIComponent(idOrSlug)}`;
}
