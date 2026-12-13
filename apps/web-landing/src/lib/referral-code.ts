// A REFERRALS CODE FROM A LINK (MESITA-6283): mesita.ai/r/<CODE>, what the
// phone's Me › Referrals shares. The code as the server stores it, or null:
// the rules of supabase/functions/_shared/partners/code.ts
// normalizePartnerCode (spaces, dashes and zero-width characters dropped,
// ASCII letters and digits only, 3 to 15, upper-cased). The page only shows
// it; the checkout in the app checks it with the server.

const SEPARATORS = /[\s ‐-―​-‍﻿-]/g;
const TYPED = /^[A-Za-z0-9]{3,15}$/;

export function referralCodeOf(raw: string): string | null {
  const typed = raw.replace(SEPARATORS, "");
  return TYPED.test(typed) ? typed.toUpperCase() : null;
}

/** The code as the phone draws it: a generated 8-character code as
 *  XXXX-XXXX (apps/mobile features/settings/partners.ts displayPartnerCode). */
export function displayReferralCode(code: string): string {
  return /^[BCDFGHJKMNPQRSTVWXYZ2-9]{8}$/.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

// THE CODE A LINK BROUGHT, KEPT (MESITA-6809): a guest who opens
// mesita.ai/r/<CODE> or /create?code=<CODE> and creates a place later, in the
// same browser within 30 days, finds the code already applied. Only this
// browser holds it; the server still checks it at the checkout.
const KEPT = "mesita.referralCode";
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

export function keepLinkCode(raw: string): void {
  const code = referralCodeOf(raw);
  if (!code) return;
  try {
    localStorage.setItem(KEPT, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Private mode or storage off: the link still works on its own page.
  }
}

/** The code in this page's ?code=, else the one a link left in the last 30 days. */
export function codeFromLink(): string {
  const fromUrl = referralCodeOf(
    new URLSearchParams(window.location.search).get("code") ?? "",
  );
  if (fromUrl) {
    keepLinkCode(fromUrl);
    return fromUrl;
  }
  try {
    const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null") as {
      code?: unknown;
      at?: unknown;
    } | null;
    if (
      kept &&
      typeof kept.code === "string" &&
      typeof kept.at === "number" &&
      Date.now() - kept.at < KEPT_MS
    ) {
      return referralCodeOf(kept.code) ?? "";
    }
  } catch {
    // Unreadable: no code.
  }
  return "";
}
