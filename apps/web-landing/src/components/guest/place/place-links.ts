// The place screens' addresses on the web (MESITA-6437).

const BUSINESS_URL = "https://business.mesita.ai";

/** A Mesita place's id (a Google-only card's is "g:…"). */
export function isMesitaPlaceId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/** Mesita Business's claim page for a place (MESITA-3103): the optional
 *  NEXT_PUBLIC_BUSINESS_URL, else the production app. */
export function businessClaimHref(placeId: string): string {
  const raw = process.env.NEXT_PUBLIC_BUSINESS_URL?.trim() || BUSINESS_URL;
  const base = raw.endsWith("/") ? raw.slice(0, -1) : raw;
  return `${base}/claim/${encodeURIComponent(placeId)}`;
}

/** Mesita Business itself, where an owner manages a claimed place's plan. */
export function businessHref(): string {
  const raw = process.env.NEXT_PUBLIC_BUSINESS_URL?.trim() || BUSINESS_URL;
  return raw.endsWith("/") ? raw.slice(0, -1) : raw;
}

/** The place's own address on the web. */
export function placePath(idOrSlug: string): string {
  return `/place/${encodeURIComponent(idOrSlug)}`;
}

export function placeContactPath(idOrSlug: string): string {
  return `${placePath(idOrSlug)}/contact`;
}

/** The place's Upgrade page: a year of Premier, no sign-in (MESITA-6904). */
export function placeUpgradePath(idOrSlug: string): string {
  return `${placePath(idOrSlug)}/upgrade`;
}

export function placeMenuPath(idOrSlug: string, index: number): string {
  return `${placePath(idOrSlug)}/menu/${index}`;
}
