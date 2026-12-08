/** Where the Business app lives (the web's lib/business-url.ts, MESITA-3103):
 *  the place's three dots and Upgrade's owner box open its claim page. */
const BUSINESS_URL = "https://business.mesita.ai";

export function businessClaimHref(placeId: string): string {
  return `${BUSINESS_URL}/claim/${encodeURIComponent(placeId)}`;
}
