import { features } from "@/lib/app-features";
import { thisApp, type App } from "@/lib/other-app";

// Who may open which root screen. Both layouts render from this table, and
// rules.test.ts walks src/app against it: a screen left out would be open to
// everyone.
//
// MESITA HAS NO GUEST MODE (Pato, 2026-12-13, MESITA-6842: "the hard filter
// is downloading the app, not creating an account"): signed out the app is
// only sign-in, a new account only onboarding, and everything else is a
// member's. Browsing without an account is the web's (apps/web-landing).

export const ROUTE_GROUPS = {
  update: ["update"],
  signedOut: ["sign-in"],
  onboarding: ["onboarding"],
  member: ["(tabs)", "add-card", "ask", "categories", "location", "pay", "place", "reserve", "reservations", "scan", "social", "tickets", "wallet"],
} as const satisfies Record<string, readonly string[]>;

export type RootRoute = (typeof ROUTE_GROUPS)[keyof typeof ROUTE_GROUPS][number];

/** Whether Home and Search are tabs of Mesita's bar, for its routes: the one
 *  switch is features.discoveryInBar (lib/app-features.ts, MESITA-8122). */
export const DISCOVERY_IN_BAR = features.discoveryInBar;

/** Me's pages, every one but index: the addresses a link may open under Me. */
export const ME_PAGES: readonly string[] = [
  "profile",
  "phone",
  "partners",
  "reservations",
  // A redirect to Reservations (MESITA-6795, MESITA-6959).
  "bookings",
  "notifications",
  "feedback",
  "plan",
  "share",
  "settings",
  "contact",
  "integrations",
  "calendar",
  "instagram",
  "delete",
  "saved",
  // A guarantor reads the Merchant account and signs it (MESITA-7125).
  "guarantor",
  // Home and Search, behind Me's Discovery button (MESITA-8122).
  "discovery",
];

/** Who may open which of Mesita Business's root screens (`business/src/app`,
 *  docs/mobile-app/two-apps.md); its layout renders from this table and
 *  rules.test.ts walks the tree against it. Any signed-in account enters the
 *  frame, a finished guest profile or not. */
export const BUSINESS_ROUTE_GROUPS = {
  update: ["update"],
  everyone: ["index", "kit"],
  anonymousOnly: ["sign-in"],
  signedIn: ["business", "delete-account"],
} as const satisfies Record<string, readonly string[]>;

export type BusinessRootRoute = (typeof BUSINESS_ROUTE_GROUPS)[keyof typeof BUSINESS_ROUTE_GROUPS][number];

/** Mesita Mini's root screens (`mini/src/app`, docs/mobile-app/two-apps.md):
 *  Mesita's own guards, with only the guest's places behind them. */
export const MINI_ROUTE_GROUPS = {
  update: ["update"],
  signedOut: ["sign-in"],
  onboarding: ["onboarding"],
  member: ["(tabs)", "add-card", "pay", "place", "reserve", "reservations", "scan", "tickets", "wallet"],
} as const satisfies Record<string, readonly string[]>;

export type MiniRootRoute = (typeof MINI_ROUTE_GROUPS)[keyof typeof MINI_ROUTE_GROUPS][number];

/** Mini's Me pages, every one but index. */
export const MINI_ME_PAGES: readonly string[] = ["profile", "phone", "reservations", "notifications", "feedback", "settings", "contact", "integrations", "instagram", "delete"];

/** The addresses Mini opens. No place's page and no list of places: `/place`
 *  has only Buy Credits and Add this card. */
const MINI_PATHS = [/^\/$/, /^\/scan$/, /^\/me$/, new RegExp(`^/me/(${MINI_ME_PAGES.join("|")})$`), /^\/buy$/, /^\/pay$/, /^\/pay\/(places|code|methods|saved-card)$/, /^\/pay\/gift\/[^/]+$/, /^\/add-card$/, /^\/tickets$/, /^\/tickets\/(visit|credit|gift|refund|receipt|report)$/, /^\/wallet\/send$/, /^\/wallet\/place\/[^/]+$/, /^\/wallet\/place\/[^/]+\/(send|buy|visits)$/, /^\/sign-in$/, /^\/place\/[^/]+\/(offers|add)$/, /^\/reserve\/[^/]+$/, /^\/reservations\/[^/]+$/, /^\/reservations\/[^/]+\/reschedule$/];

/** Mesita Business's addresses (docs/mobile-app/two-apps.md): the only ones
 *  that app opens, and none of Mesita's. */
const BUSINESS_PATHS = [
  /^\/business$/,
  /^\/business\/(places|add|account|google)$/,
  /^\/business\/(claim|join)\/[^/]+$/,
  /^\/business\/place\/[^/]+(\/[a-z-]+)?$/,
  // Commerce's and Admin's sub-pages (MESITA-7581).
  /^\/business\/place\/[^/]+\/(payments|admin)\/[a-z]+$/,
];

/** The addresses a link may open, as patterns. `instagram` (in ME_PAGES) is
 *  the live Instagram-claim screen, not VIP. */
const PATHS = [/^\/$/, /^\/search$/, /^\/me\/discovery\/search$/, /^\/buy$/, /^\/scan$/, /^\/ask$/, /^\/me$/, new RegExp(`^/me/(${ME_PAGES.join("|")})$`), /^\/pay$/, /^\/pay\/(places|code|bid|methods|saved-card)$/, /^\/add-card$/, /^\/tickets$/, /^\/tickets\/(visit|credit|gift|bid|referral|receipt|report)$/, /^\/pay\/gift\/[^/]+$/, /^\/wallet\/send$/, /^\/wallet\/place\/[^/]+$/, /^\/wallet\/place\/[^/]+\/(send|buy)$/, /^\/location$/, /^\/sign-in$/, /^\/place\/add$/, /^\/place\/[^/]+$/, /^\/place\/[^/]+\/(menu|contact|offers|upgrade)$/, /^\/reserve\/[^/]+$/, /^\/reservations$/, /^\/reservations\/[^/]+$/, /^\/reservations\/[^/]+\/reschedule$/, /^\/social\/person$/, /^\/social\/report$/];

const APP_PATHS: Record<App, readonly RegExp[]> = { consumer: PATHS, business: BUSINESS_PATHS, mini: MINI_PATHS };

/** A path this app (`thisApp`) has a screen for. */
export function isAppPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0].replace(/(.)\/$/, "$1");
  return APP_PATHS[thisApp].some((p) => p.test(bare));
}
