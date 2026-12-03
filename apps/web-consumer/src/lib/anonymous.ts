// ANONYMOUS MODE (MESITA-4246, Pato 2026-11-17). A visitor with no session,
// or signed in but not onboarded, explores Home, Search, places and Social.
// Every Edge Function call goes through invokeEF, and invokeEF asks this
// module first, so ONE table decides what an anonymous visitor may call:
//
//   open    public reads and the sign-in/onboarding calls: go through.
//   quiet   tracking and background reads: answered without a call, so no
//           social event, no 401 and no paid Google call ever leaves.
//   action  a real action on an open screen (Save, Buy, a person, Ask): the
//           visitor is sent to Sign with `next` = where they stand, and
//           comes back.
//
// A function missing from the table fails quietly without a call (a member
// read on a shared component, a write on a walled screen): nothing leaves,
// and nothing yanks the visitor to Sign while a page loads. Walled screens
// never render for an anonymous visitor anyway (the proxy and the layout).
//
// The viewer is set by ConsumerIdentityProvider from the layout's server
// read. `unknown` (a session whose profile read failed) is not anonymous:
// its actions go through, only tracking stays quiet (MESITA-4246, E7).

import { href } from "@/lib/routes/href";
import { withNext } from "@/lib/auth-redirect";
import { signActionFromNext, type SignAction } from "@/lib/sign-intent";

export type Viewer = "anonymous" | "member" | "unknown";

let viewer: Viewer = "member";

export function setViewer(v: Viewer): void {
  viewer = v;
}

// NO SESSION, NO MEMBER READ (Pato, 2026-11-18, MESITA-4317: "you are
// expiring the anonymous session too soon"). There is no anonymous session
// to expire: a visitor without an account holds no session at all. But the
// bar's avatar and a place card's actions read the profile, the profile
// function answers 401 without a session, and that 401 left for
// /auth/clear-session and then said "Your session expired. Sign in again."
// The calls below need a session (a visitor signed in but not onboarded
// makes them on Sign and Onboard), so invokeEF asks the browser's own
// session store first (a local read, no network) and, without one, they
// never leave.
export const NEEDS_SESSION = new Set([
  "consumer-phone-signin",
  "consumer-profile-get",
  "consumer-profile-update",
  "consumer-instagram-claim",
]);

export function currentViewer(): Viewer {
  return viewer;
}

const OPEN = new Set([
  "consumer-place-get",
  "consumer-places-list",
  "consumer-catalog-list",
  "consumer-premier-ad-record",
  "consumer-vouchers-list",
  "consumer-gift-preview-get",
  "consumer-pay-place-name-get",
  "consumer-activity-list",
  // MESITA-5060: a friend opening a share link usually has no account.
  "consumer-share-open-track",
  // Sign and onboarding run while the visitor is still anonymous.
  "consumer-phone-signin",
  "consumer-profile-get",
  "consumer-profile-update",
  "consumer-instagram-claim",
]);

const QUIET = new Set([
  "consumer-event-track",
  "consumer-place-share-track",
  "consumer-saved-places-list",
  "consumer-saved-locations-list",
  "consumer-reservations-list",
  "consumer-cards-list",
  "consumer-notifications-list",
  "consumer-pay-places-list",
  "consumer-visits-list",
  "consumer-wallet-get",
  "consumer-plan-get",
  "consumer-premier-refill-get",
  // Paid Google calls: anonymous Search lists stored places only.
  "consumer-geocode-reverse",
  "consumer-places-suggest",
]);

/** `answer` null: no call and a quiet failure (the caller's own empty or
 *  error state), for reads whose empty shape is not a plain list. */
// Actions an open screen offers. Reserve, Ask, Pay and adding a place are
// walled routes, so the proxy sends those to Sign before any call.
const ACTION = new Set([
  "consumer-person-get",
  "consumer-voucher-buy",
  "consumer-loyalty-card-add",
  "consumer-location-save",
  "consumer-place-report",
  "consumer-memo-ask",
  "consumer-gift-claim",
  "consumer-gift-send",
  "consumer-reservation-create",
]);

export type AnonymousGate =
  | { kind: "pass" }
  | { kind: "quiet"; answer: Record<string, unknown> | null }
  | { kind: "sign"; intent: SignIntent | null };

/** What a pending action was, so Sign can say why and finish it after. */
export type SignIntent = { kind: "save"; placeId: string };

// What a quiet call answers: the empty shape its caller already handles.
const QUIET_ANSWER: Record<string, Record<string, unknown>> = {
  "consumer-event-track": {},
  "consumer-place-share-track": {},
  "consumer-places-suggest": { predictions: [], idleSec: null },
  "consumer-saved-places-list": { ids: [], places: [] },
  "consumer-saved-locations-list": { locations: [] },
  "consumer-reservations-list": { reservations: [] },
  "consumer-cards-list": { cards: [], test_mode: false },
  "consumer-pay-places-list": { places: [] },
  "consumer-visits-list": { visits: [], truncated: false },
};

/** The gate for one call (pure: the viewer and the call in, a verdict out). */
export function anonymousGate(
  v: Viewer,
  fn: string,
  body: Record<string, unknown>,
  held = true,
): AnonymousGate {
  if (v === "member") return { kind: "pass" };
  if (!held && NEEDS_SESSION.has(fn)) {
    return { kind: "quiet", answer: null };
  }
  if (OPEN.has(fn)) return { kind: "pass" };
  const isSave =
    fn === "consumer-activity-track" &&
    body.kind === "saved" &&
    body.on !== false;
  // A session whose profile read failed (`unknown`) still reads and acts;
  // only its tracking stays quiet (MESITA-4246, E7).
  if (v === "unknown") {
    const tracking =
      fn === "consumer-event-track" ||
      fn === "consumer-place-share-track" ||
      (fn === "consumer-activity-track" && !isSave);
    return tracking
      ? { kind: "quiet", answer: QUIET_ANSWER[fn] ?? {} }
      : { kind: "pass" };
  }
  if (fn === "consumer-activity-track") {
    // A view is tracking; a save is the visitor's own act.
    if (isSave) {
      const placeId = typeof body.place_id === "string" ? body.place_id : "";
      return {
        kind: "sign",
        intent: placeId ? { kind: "save", placeId } : null,
      };
    }
    // A SIGNED-OUT VIEW COUNTS (Pato, 2026-11-18, MESITA-4326: "counts
    // only"): the function writes a view with no person; nothing names it.
    if (body.kind === "viewed") return { kind: "pass" };
    return { kind: "quiet", answer: { kind: body.kind, on: false } };
  }
  if (QUIET.has(fn)) return { kind: "quiet", answer: QUIET_ANSWER[fn] ?? null };
  if (ACTION.has(fn)) return { kind: "sign", intent: null };
  return { kind: "quiet", answer: null };
}

const INTENT_KEY = "mesita.signIntent";

/** The pending action, kept for the tab across Sign (sessionStorage). */
export function saveSignIntent(intent: SignIntent | null): void {
  try {
    if (intent)
      sessionStorage.setItem(
        INTENT_KEY,
        JSON.stringify({ ...intent, at: Date.now() }),
      );
    else sessionStorage.removeItem(INTENT_KEY);
  } catch {
    // Private mode: the visitor signs in and taps Save again.
  }
}

/** Read and clear the pending action. One use, and only for 30 minutes, so
 *  a link can never carry a write (MESITA-4246, E5). */
export function takeSignIntent(): SignIntent | null {
  try {
    const raw = sessionStorage.getItem(INTENT_KEY);
    sessionStorage.removeItem(INTENT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as {
      kind?: unknown;
      placeId?: unknown;
      at?: unknown;
    };
    if (typeof v.at !== "number" || Date.now() - v.at > 30 * 60_000)
      return null;
    if (v.kind === "save" && typeof v.placeId === "string")
      return { kind: "save", placeId: v.placeId };
    return null;
  } catch {
    return null;
  }
}

/** Where Sign sends an anonymous visitor back to: the page they are on. */
export function signHref(next: string): string {
  return withNext(href("sign"), next);
}

// ASK BEFORE SENDING (Pato, 2026-11-17, MESITA-4288: "likes or reservations
// or offers require sign and display the modal before aggressively
// redirecting"): a gated tap no longer jumps to Sign. It opens SignGateModal,
// which says why ("Sign in to save places") and offers Sign in
// or Not now. Only Continue keeps the intent and goes to Sign.

/** Why the modal is up: a save, or what the target path is for. */
export type SignGateReason = "save" | SignAction;

/** One pending ask: where Sign returns to, and the action it finishes. */
export type SignGate = {
  next: string;
  intent: SignIntent | null;
  reason: SignGateReason;
};

let gate: SignGate | null = null;
const gateListeners = new Set<() => void>();

function setGate(g: SignGate | null): void {
  gate = g;
  for (const l of gateListeners) l();
}

export function subscribeSignGate(l: () => void): () => void {
  gateListeners.add(l);
  return () => gateListeners.delete(l);
}

export function currentSignGate(): SignGate | null {
  return gate;
}

/** Ask the visitor to sign in for `next` (a path in this app). */
export function openSignGate(next: string, intent: SignIntent | null): void {
  setGate({
    next,
    intent,
    reason: intent?.kind === "save" ? "save" : signActionFromNext(next),
  });
}

export function closeSignGate(): void {
  setGate(null);
}

/** Sign in: keep the intent for the tab, then go to Sign. */
export function continueToSign(g: SignGate): void {
  if (typeof window === "undefined") return;
  saveSignIntent(g.intent);
  setGate(null);
  window.location.assign(signHref(g.next));
}

/** A gated action where the visitor stands: ask first (browser only). */
export function requestSignIn(intent: SignIntent | null): void {
  if (typeof window === "undefined") return;
  openSignGate(`${window.location.pathname}${window.location.search}`, intent);
}
