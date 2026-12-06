// Public Mesita URLs and contact lines — one place so Me › Contact, Settings
// and the account-deletion copy cannot drift apart.
//
// THE LEGAL PAGES LIVE ON landing.mesita.ai, NO `www.` (MESITA-1888,
// MESITA-3399). The consumer app is on the apex mesita.ai; web-landing
// canonicalizes on https://landing.mesita.ai in layout.tsx `metadataBase`,
// sitemap.ts and robots.ts, and serves /terms and /privacy there. The
// constants once said `www.` and the two legal rows below pointed at routes
// that did not exist, so Me › Help › Legal 404'd in production. Do not
// reintroduce a `www.` host here — __tests__/mesita-contact.test.ts fails the
// build if one comes back.

export const MESITA_SUPPORT_EMAIL = "support@mesita.ai";
/** The place's ownership box: a phone, not an email (Pato, MESITA-3906: "don't
 *  write but a phone number to contact Mesita"). A PLACEHOLDER until Pato gives
 *  the real line ("random fake number for the moment"): change both here. */
export const MESITA_PHONE = "+52 000 000 0000";
export const MESITA_PHONE_TEL = "tel:+520000000000";
export const MESITA_PRIVACY_EMAIL = "privacy@mesita.ai";
export const MESITA_INSTAGRAM_URL = "https://instagram.com/mesita.ai";
export const MESITA_INSTAGRAM_HANDLE = "@mesita.ai";
export const MESITA_TERMS_URL = "https://landing.mesita.ai/terms";
export const MESITA_PRIVACY_URL = "https://landing.mesita.ai/privacy";
