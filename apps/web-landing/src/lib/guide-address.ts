import { cityById } from "@/lib/cities";

// THE GUIDE'S ADDRESSES (MESITA-8167): `/discover`, one page per city at
// `/discover/<city id>`, and the same page in Spanish at
// `/es/discover/<city id>`, an address of its own because a search engine
// asks for a page with no language and would only ever read the English one.
// Bare `/es/discover` is a redirect to `/discover` (next.config.ts). Pure:
// the proxy, the server pages and the browser read the same rules.

/** Where the Guide opens with no city in the address and nothing stored. */
export const DEFAULT_CITY_ID = "monterrey";

/** The header proxy.ts sets on a request for an `/es/` address. It is
 *  overwritten on the way in, so a visitor cannot forge it. */
export const SPANISH_ADDRESS_HEADER = "x-mesita-spanish-address";

type GuideAddress = {
  /** The Spanish address, `/es/discover/<city>`. */
  spanish: boolean;
  /** The city in the address, or null on plain `/discover`. */
  cityId: string | null;
};

/** The Guide address a pathname is, or null for any other page and for a
 *  city that does not exist. */
export function guideAddress(pathname: string): GuideAddress | null {
  const parts = pathname.split("/").filter(Boolean);
  const spanish = parts[0] === "es";
  const [root, cityId, ...rest] = spanish ? parts.slice(1) : parts;
  if (root !== "discover" || rest.length > 0) return null;
  if (cityId === undefined) return spanish ? null : { spanish, cityId: null };
  return cityById(cityId) ? { spanish, cityId } : null;
}

export function cityHref(cityId: string, spanish: boolean): string {
  return `${spanish ? "/es" : ""}/discover/${cityId}`;
}

/** Does this address read in Spanish whatever the visitor's device says? Any
 *  `/es/discover/…`, a city that does not exist included: proxy.ts sees no
 *  other `/es/` address. */
export function isSpanishAddress(pathname: string): boolean {
  return pathname.startsWith("/es/discover/");
}
