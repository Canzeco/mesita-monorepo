// THE CUSTOMER APP IN A BROWSER, app.mesita.ai (MESITA-8138). mesita.ai signs
// no one in and sells nothing, so Buy Credits leaves for the app (Pato,
// 2026-12-29, MESITA-8148: "te va a mandar a app.mesita.ai"). The app keeps
// the address through sign-in, so the customer signs in first and lands on
// that place's vouchers.
export const APP_URL = "https://app.mesita.ai";

/** A place's Buy Credits screen in the app (`wallet/place/[id]/buy`). */
export function appBuyHref(placeId: string): string {
  return `${APP_URL}/wallet/place/${encodeURIComponent(placeId)}/buy`;
}
