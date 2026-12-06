// Consumer-scoped local data reconciliation.
//
// Saved places (`mesita:saved-places` + `mesita:saved-place-previews`) and
// saved locations (`mesita:saved-locations`, MESITA-2380) are stored in the
// browser. Saved places are a CACHE of the server's `saved` activity since
// MESITA-2442, saved locations of the server's since MESITA-2400. Because that state
// lives in localStorage, it survives BOTH a consumer sign-out AND a
// server-side admin database reset wipe. So a
// second consumer signing in on the same browser — or the same operator
// re-creating an account after a reset — would otherwise inherit the previous
// consumer's saved places (stale rows from the old data).
//
// The fix is an ownership stamp: record which consumer the browser's client-only
// data belongs to, and wipe it whenever a different consumer owns the session.
// One check covers all three cases (reset, sign-out → new account, account
// switch) because they all surface the same way here — a consumer id that no
// longer matches the stamp.
//
// Device-level preferences (language, default city, permission + notification
// toggles) are deliberately NOT cleared: those belong to the browser/device, not
// to the account, so they should persist across sign-ins.

import { clearHomeSeenLocal } from "./catalog-modes";
import { clearNotificationsSeenLocal } from "./notifications-seen";
import { clearSavedLocationsLocal } from "./saved-locations";
import { clearSavedPlacesLocal } from "./saved-places";
import { clearScreenCache } from "./screen-cache";
import { forgetShareCode } from "./share-code";

const OWNER_KEY = "mesita:consumer-owner";

// Reconcile the stored owner against the currently signed-in consumer. A no-op
// on the common path (same consumer re-mounting); on a mismatch it clears the
// consumer-scoped local stores and re-stamps the owner. Pass null for a
// signed-out browser (clears + drops the stamp). SSR-safe: no-ops without a
// window.
//
// First load after this ships: no stamp exists yet, so any pre-existing local
// favorites are cleared once — their provenance is unknown, so treating them as
// not-belonging-to-this-account is the safe default (and is exactly what a
// browser dirtied by an earlier reset needs). This is intentional; do not add a
// "grace" branch that adopts un-stamped data, or the cross-account/reset leak
// this guards against comes back on any already-dirty browser.
export function reconcileConsumerLocalOwner(consumerId: string | null): void {
  if (typeof window === "undefined") return;

  let owner: string | null;
  try {
    owner = window.localStorage.getItem(OWNER_KEY);
  } catch {
    // Private mode / storage blocked: the owner is unknown, so the in-memory
    // screen data is not trusted across this mount (MESITA-3014).
    clearScreenCache();
    return;
  }
  if (owner === consumerId) return;

  // The screens' in-memory data too (MESITA-3014): a sign-out and sign-in are
  // soft navigations, so module memory would otherwise carry the last
  // account's profile and reservations into the next one.
  clearScreenCache();
  clearSavedPlacesLocal();
  clearSavedLocationsLocal();
  clearNotificationsSeenLocal();
  // MESITA-6079: what the last guest was shown must not order the next feed.
  clearHomeSeenLocal();
  // MESITA-5060: the share code names its guest; the next one gets their own.
  forgetShareCode();

  try {
    if (consumerId) window.localStorage.setItem(OWNER_KEY, consumerId);
    else window.localStorage.removeItem(OWNER_KEY);
  } catch {
    /* best effort — the clear above already ran */
  }
}
