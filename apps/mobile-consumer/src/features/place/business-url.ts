/** Where the Business app lives (the web's lib/business-url.ts, MESITA-3103):
 *  the place's three dots and Upgrade's owner box open its claim page. */
const BUSINESS_URL = "https://business.mesita.ai";

export function businessClaimHref(placeId: string): string {
  return `${BUSINESS_URL}/claim/${encodeURIComponent(placeId)}`;
}

/** Business › Add (MESITA-6349): find your place, then claim it. Home's
 *  "Upgrade your place" opens it, since a place is upgraded only once
 *  it is claimed. */
export function businessFindHref(): string {
  return `${BUSINESS_URL}/add`;
}
