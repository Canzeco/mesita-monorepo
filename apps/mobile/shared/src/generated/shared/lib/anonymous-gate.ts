// ANONYMOUS MODE's call table (MESITA-4246; shared with the phone since
// MESITA-5511). Pure rules only: each client asks it before every Edge
// Function call, so ONE table decides what a visitor without an onboarded
// account may call, on the web and on the phone alike:
//
//   open    public reads and the sign-in/onboarding calls: go through.
//   quiet   tracking and background reads: answered without a call, so no
//           social event, no 401 and no paid Google call ever leaves.
//   action  a real action on an open screen (Save, Buy, a person): the
//           visitor is asked to sign in (the "Sign in to …" card) and comes
//           back where they stood.
//
// A function missing from the table fails quietly without a call (a member
// read on a shared component, a write on a walled screen): nothing leaves,
// and nothing yanks the visitor to Sign while a screen loads.
//
// `unknown` (a session whose profile read failed) is not anonymous: its
// actions go through, only tracking stays quiet (MESITA-4246, E7).

import { placeProfileWord, type PlaceProfileCatalogKey } from "../i18n/catalog";

export type Viewer = "anonymous" | "member" | "unknown";

// NO SESSION, NO MEMBER READ (MESITA-4317): these need a session (a visitor
// signed in but not onboarded makes them on Sign and Onboard). Without one
// they never leave, so no 401 says "Your session expired".
export const NEEDS_SESSION: ReadonlySet<string> = new Set([
  "consumer-phone-signin",
  "consumer-profile-get",
  "consumer-profile-update",
  "consumer-instagram-claim",
]);

const OPEN: ReadonlySet<string> = new Set([
  "consumer-place-get",
  "consumer-places-list",
  "consumer-catalog-list",
  "consumer-premier-ad-record",
  "consumer-vouchers-list",
  "consumer-gift-preview-get",
  "consumer-guarantor-link-get",
  "consumer-pay-place-name-get",
  "consumer-activity-list",
  // A visitor talks to Memo on mesita.ai (MESITA-7170), under limits of its
  // own: it finds places and never books.
  "consumer-memo-ask",
  // MESITA-5060: a friend opening a share link usually has no account.
  "consumer-share-open-track",
  // Sign and onboarding run while the visitor is still anonymous.
  "consumer-phone-signin",
  "consumer-profile-get",
  "consumer-profile-update",
  "consumer-instagram-claim",
]);

const QUIET: ReadonlySet<string> = new Set([
  "consumer-event-track",
  "consumer-place-share-track",
  "consumer-saved-places-list",
  "consumer-saved-addresses-list",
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

// Actions an open screen offers. Reserve, Pay and adding a place are
// walled screens, so the visitor is asked to sign in before any call.
const ACTION: ReadonlySet<string> = new Set([
  "consumer-person-get",
  "consumer-voucher-buy",
  "consumer-saved-address-save",
  "consumer-loyalty-card-add",
  "consumer-gift-claim",
  "consumer-gift-send",
  "consumer-reservation-create",
]);

/** What a pending action was, so Sign can say why and finish it after. */
export type SignIntent = { kind: "save"; placeId: string };

export type AnonymousGate =
  | { kind: "pass" }
  /** `answer` null: no call and a quiet failure (the caller's own empty or
   *  error state), for reads whose empty shape is not a plain list. */
  | { kind: "quiet"; answer: Record<string, unknown> | null }
  | { kind: "sign"; intent: SignIntent | null };

// What a quiet call answers: the empty shape its caller already handles.
const QUIET_ANSWER: Record<string, Record<string, unknown>> = {
  "consumer-event-track": {},
  "consumer-place-share-track": {},
  "consumer-places-suggest": { predictions: [], idleSec: null },
  "consumer-saved-places-list": { ids: [], places: [] },
  "consumer-saved-addresses-list": { addresses: [] },
  "consumer-reservations-list": { reservations: [] },
  "consumer-cards-list": { cards: [], test_mode: false },
  "consumer-pay-places-list": { places: [] },
  "consumer-visits-list": { visits: [], truncated: false },
};

/** The gate for one call (pure: the viewer and the call in, a verdict out).
 *  `held`: does the client hold a session? (only NEEDS_SESSION reads it) */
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
    // A SIGNED-OUT VIEW COUNTS (MESITA-4326, "counts only"): the function
    // writes a view with no person; nothing names it.
    if (body.kind === "viewed") return { kind: "pass" };
    return { kind: "quiet", answer: { kind: body.kind, on: false } };
  }
  if (QUIET.has(fn)) return { kind: "quiet", answer: QUIET_ANSWER[fn] ?? null };
  if (ACTION.has(fn)) return { kind: "sign", intent: null };
  return { kind: "quiet", answer: null };
}

/** How long a pending Save waits for the visitor to come back signed in.
 *  One use, never in a link, so a link cannot make anyone save (E5). */
export const SIGN_INTENT_TTL_MS = 30 * 60_000;

/** Why the "Sign in to …" card is up. */
export type SignGateReason =
  | "save"
  | "reserve"
  | "offers"
  | "pay"
  | "social"
  | "gift"
  | "place"
  | "plain";

// SIGN IN FIRST, ASKED NOT FORCED (MESITA-4288): an anonymous visitor's gated
// tap opens a card saying what the sign-in is for, an ink Sign in and a grey
// Not now. It names no method (MESITA-4317). The title and the line are
// explanations and read in the visitor's language from the place catalog
// (MESITA-5954); "Sign in" and "Not now", the buttons, stay English.
const SIGN_GATE_KEYS: Record<SignGateReason, { title: PlaceProfileCatalogKey; line: PlaceProfileCatalogKey }> = {
  save: { title: "signGateSaveTitle", line: "signGateSaveLine" },
  reserve: { title: "signGateReserveTitle", line: "signGateReserveLine" },
  offers: { title: "signGateOffersTitle", line: "signGateOffersLine" },
  pay: { title: "signGatePayTitle", line: "signGatePayLine" },
  social: { title: "signGateSocialTitle", line: "signGateSocialLine" },
  gift: { title: "signGateGiftTitle", line: "signGateGiftLine" },
  place: { title: "signGateSaveTitle", line: "signGateSaveLine" },
  plain: { title: "signGatePlainTitle", line: "signGatePlainLine" },
};

/** The sign-in card's words for `reason`, in `locale` (English with none). */
export function signGateCopy(reason: SignGateReason, locale?: string | null): { title: string; line: string } {
  const keys = SIGN_GATE_KEYS[reason] ?? SIGN_GATE_KEYS.plain;
  return { title: placeProfileWord(locale, keys.title), line: placeProfileWord(locale, keys.line) };
}
