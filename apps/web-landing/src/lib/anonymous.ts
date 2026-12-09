// ANONYMOUS ONLY (MESITA-6431). A visitor on mesita.ai can never sign in: the
// web shows places, the phone app does everything else. Every Edge Function
// call asks the ONE call table first, @mesita/place-profile/lib/anonymous-gate
// (open, quiet, action), which the phone reads too (MESITA-5511). This module
// is what is left of the old guest web's browser half (MESITA-4246): an action
// never opens a sign-in card, it opens the download page, /app.

export {
  anonymousGate,
  NEEDS_SESSION,
  type AnonymousGate,
  type Viewer,
} from "@mesita/place-profile/lib/anonymous-gate";

/** Where everything the web cannot do goes: the download page we own. */
export const APP_PAGE = "/app";

/** A gated action where the visitor stands: open the download page. A full
 *  load, not a client push: /app may be a server route that sends to a store. */
export function openApp(): void {
  if (typeof window === "undefined") return;
  window.location.assign(new URL(APP_PAGE, window.location.origin).href);
}

const ANONYMOUS_ID_KEY = "mesita.anonymousId";
let anonymousId: string | null = null;

/** THE VISITOR'S SESSION ID (MESITA-5524): random, made here, kept for the
 *  tab. It rides a signed-out view so Business Views can tell one visitor
 *  from another. It names nobody: no account and no row is made for it. */
export function anonymousSessionId(): string {
  if (anonymousId) return anonymousId;
  try {
    anonymousId = sessionStorage.getItem(ANONYMOUS_ID_KEY);
  } catch {
    // Private mode: the id lives as long as the page.
  }
  if (!anonymousId) {
    anonymousId = crypto.randomUUID();
    try {
      sessionStorage.setItem(ANONYMOUS_ID_KEY, anonymousId);
    } catch {
      // Private mode.
    }
  }
  return anonymousId;
}
