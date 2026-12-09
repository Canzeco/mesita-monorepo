// A REFERRALS CODE FROM A LINK (MESITA-6283): mesita.ai/r/<CODE>, what the
// phone's Me › Referrals shares. The code as the server stores it, or null:
// the rules of supabase/functions/_shared/partners/code.ts
// normalizePartnerCode (spaces, dashes and zero-width characters dropped,
// ASCII letters and digits only, 4 to 15, upper-cased). The page only shows
// it; the checkout in the app checks it with the server.

const SEPARATORS = /[\s ‐-―​-‍﻿-]/g;
const TYPED = /^[A-Za-z0-9]{4,15}$/;

export function referralCodeOf(raw: string): string | null {
  const typed = raw.replace(SEPARATORS, "");
  return TYPED.test(typed) ? typed.toUpperCase() : null;
}

/** The code as the phone draws it: a generated 8-character code as
 *  XXXX-XXXX (apps/mobile features/settings/partners.ts displayPartnerCode). */
export function displayReferralCode(code: string): string {
  return /^[BCDFGHJKMNPQRSTVWXYZ2-9]{8}$/.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}
