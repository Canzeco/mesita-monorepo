// Who may open which root screen. Both layouts render from this table, and
// routes.test.ts walks src/app against it: a screen left out would be open to
// everyone.

export const ROUTE_GROUPS = {
  update: ["update"],
  suspended: ["suspended"],
  onboarding: ["onboarding"],
  // ANONYMOUS MODE (MESITA-5511, the web's OPEN_ROUTES, MESITA-4246): a
  // guest without an account opens Home, Search, a place and its menu and
  // contact (place/[id]'s own guard walls Offers and Report, place's Add).
  // Categories and Location are Home's own windows. Reserve, Bookings, a
  // person and the Wallet are a member's: a tap asks first (useMemberPush),
  // a link goes to sign-in and comes back.
  everyone: ["(tabs)", "categories", "location", "open", "place"],
  anonymousOnly: ["sign-in", "welcome"],
  membersOnly: ["reserve", "reservations", "social", "wallet"],
} as const satisfies Record<string, readonly string[]>;

export type RootRoute = (typeof ROUTE_GROUPS)[keyof typeof ROUTE_GROUPS][number];

/** Me's pages behind its own guard: every one but index. */
export const ME_PAGES: readonly string[] = [
  "profile",
  "phone",
  "welcome",
  "partners",
  "class",
  "reservations",
  "notifications",
  "tickets",
  "visit",
  "gift",
  "credit",
  "card",
  "add-card",
  "saved-card",
  "plan",
  "share",
  "settings",
  "contact",
  "feedback",
  "refunds",
  "integrations",
  "calendar",
  "instagram",
  "delete",
  "saved",
];

/** The addresses a link may open, as patterns. vip-code and vip-agency are
 *  gone (MESITA-5391): web's own /me/vip/code and /me/vip/agency are just
 *  redirect(CONSUMER_ROUTES.me) stubs (MESITA-5296, "THERE IS NO VIP YET");
 *  instagram stays — it's the live Instagram-claim screen, not VIP (its
 *  route file was named vip-instagram until MESITA-5400, to match the
 *  web's live /me/instagram). */
const PATHS = [/^\/$/, /^\/search$/, /^\/bookings$/, /^\/me$/, /^\/me\/(profile|phone|welcome|partners|class|reservations|notifications|tickets|visit|gift|credit|card|add-card|saved-card|plan|share|settings|contact|feedback|refunds|integrations|calendar|instagram|delete|saved)$/, /^\/pay$/, /^\/pay\/code$/, /^\/pay\/receipt$/, /^\/pay\/gift\/[^/]+$/, /^\/wallet\/send$/, /^\/wallet\/place\/[^/]+$/, /^\/wallet\/place\/[^/]+\/(send|buy)$/, /^\/location$/, /^\/open$/, /^\/sign-in$/, /^\/place\/add$/, /^\/place\/[^/]+$/, /^\/place\/[^/]+\/(menu|contact|report|offers)$/, /^\/reserve\/[^/]+$/, /^\/reservations$/, /^\/reservations\/[^/]+$/, /^\/reservations\/[^/]+\/reschedule$/, /^\/social\/person$/, /^\/social\/report$/];

export function isAppPath(path: string): boolean {
  const bare = path.split(/[?#]/)[0].replace(/(.)\/$/, "$1");
  return PATHS.some((p) => p.test(bare));
}
