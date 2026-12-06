// ANONYMOUS MODE (MESITA-4246, Pato 2026-11-17). A visitor with no session,
// or signed in but not onboarded, explores Home, Search, places and Social.
// Every Edge Function call goes through invokeEF, and invokeEF asks the ONE
// call table first: @mesita/place-profile/lib/anonymous-gate (open, quiet,
// action), which the phone reads too (MESITA-5511). This module keeps the
// browser half: who is looking, the pending Save, and the "Sign in to …"
// card's state. Walled screens never render for an anonymous visitor anyway
// (the proxy and the layout).
//
// The viewer is set by ConsumerIdentityProvider from the layout's server
// read. `unknown` (a session whose profile read failed) is not anonymous:
// its actions go through, only tracking stays quiet (MESITA-4246, E7).

import { href } from "@/lib/routes/href";
import { withNext } from "@/lib/auth-redirect";
import { signActionFromNext } from "@/lib/sign-intent";
import {
  SIGN_INTENT_TTL_MS,
  type SignGateReason,
  type SignIntent,
  type Viewer,
} from "@mesita/place-profile/lib/anonymous-gate";

export {
  anonymousGate,
  NEEDS_SESSION,
  type AnonymousGate,
  type SignGateReason,
  type SignIntent,
  type Viewer,
} from "@mesita/place-profile/lib/anonymous-gate";

let viewer: Viewer = "member";

export function setViewer(v: Viewer): void {
  viewer = v;
}

export function currentViewer(): Viewer {
  return viewer;
}

const ANONYMOUS_ID_KEY = "mesita.anonymousId";
let anonymousId: string | null = null;

/** THE VISITOR'S SESSION ID (MESITA-5524): random, made here, kept for the
 *  tab. It rides a signed-out view so Business Views can tell one visitor
 *  from another ("Anonymous user · 4F2A91"). It names nobody: no account and
 *  no row is made for it. */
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
    if (typeof v.at !== "number" || Date.now() - v.at > SIGN_INTENT_TTL_MS)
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
// which says why ("Sign in to like places") and offers Sign in
// or Not now. Only Continue keeps the intent and goes to Sign.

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
