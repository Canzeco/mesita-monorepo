// THE LEGACY REDIRECT TABLE, BARE (moved out of next.config.ts, MESITA-2138).
//
// Static legacy → canonical redirects live here as zero-render 308s
// (MESITA-899). Redirects with logic (query mapping — /me/[tab]) stay as
// server pages. Query strings are preserved automatically. The redirect
// table is pinned by src/lib/__tests__/consumer-route-contract.test.ts;
// route-structure T4 proves every destination resolves in at most two hops
// and T7 proves the load-bearing entries exist.
//
// A REDIRECT WHOSE SOURCE IS A LIVE ROUTE SHADOWS IT ENTIRELY — the page
// never renders and typecheck, build and the whole vitest suite stay green.
// Nothing here may name /home/nearby, /home/popular, /home/social, /search,
// /me or any live /me/<box> as a source (/me/reservations, /me/tickets,
// /me/favorites, /me/vip and /me/class are not live: they are redirected below).
// Pay is /wallet (MESITA-5443): /pay and its children (/pay/code, /pay/bill/<id>,
// /pay/receipt/<id>, /pay/place/<placeId>, /pay/pick) are retired and redirect
// to /wallet. The bare /wallet source appears only as query rows (?gift=,
// ?place=), which fire only with their query so the Wallet page is never
// shadowed. /wallet's live children (/wallet/place/<placeId>,
// /wallet/gift/<token>, /wallet/bill/<id>, /wallet/receipt/<id>, /wallet/pay)
// are listed by name, never as a `:param` that would swallow a live one. The
// one `:param` under /pay (a bare place id, MESITA-4013) matches a Mesita id
// and nothing else.
//
// BARE ONLY. The /web and /mob surface prefixes are retired (MESITA-3013):
// SURFACE_PREFIX_REDIRECTS below sends each to its bare path in one 308, and
// a prefixed retired address then takes a second hop through this table.
import { ticketsHref } from "./ticket-kinds";

/** The slice of Next's redirect shape this table uses. `has` matches a held
 *  query (MESITA-3688: `?tab=reservations` on the Favorites addresses). */
export type Redirect = {
  source: string;
  destination: string;
  permanent: boolean;
  has?: Array<{ type: "query"; key: string; value: string }>;
};

/** A Mesita row id, as a path-to-regexp group: the only thing a bare
 *  `/pay/<x>` or `/wallet/<x>` forward may take for a place. */
const ROW_ID =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

export const LEGACY_REDIRECTS: Redirect[] = [
  // BOOKINGS IS /reservations/<chip> (MESITA-5442). A reservation's own page
  // stays /reservation/<id>.
  { source: "/me/reservations", destination: "/reservations/upcoming", permanent: true },
  { source: "/me/reservations/past", destination: "/reservations/past", permanent: true },
  { source: "/me/reservations/calendar", destination: "/reservations/calendar", permanent: true },
  // Bare /me/tickets is Tickets' default chip, Visits: a 307.
  { source: "/me/tickets", destination: ticketsHref(), permanent: false },
  // Bare /home and /home/places (no row=all) roll a tab in the proxy
  // (supabase/middleware.ts, homeRollTarget); no row may catch them.
  // PAY IS /wallet (MESITA-5443): the tab and its money screens. Query rows
  // match an id (or a gift key) only and sit above the plain row, so
  // /pay?tab=prepay lands on /wallet?tab=prepay, the Prepay sheet.
  { source: "/pay", has: [{ type: "query", key: "payment", value: `(?<id>${ROW_ID})` }], destination: "/wallet/receipt/:id", permanent: true },
  { source: "/pay", has: [{ type: "query", key: "tab", value: `(?<id>${ROW_ID})` }], destination: "/wallet/bill/:id", permanent: true },
  { source: "/pay", has: [{ type: "query", key: "place", value: `(?<id>${ROW_ID})` }], destination: "/wallet/pay?from=:id", permanent: true },
  { source: "/pay", destination: "/wallet", permanent: true },
  { source: "/pay/code", destination: "/wallet/pay", permanent: true },
  { source: "/pay/bill/:billId", destination: "/wallet/bill/:billId", permanent: true },
  { source: "/pay/receipt/:paymentId", destination: "/wallet/receipt/:paymentId", permanent: true },
  // Printed table QRs: a place's door opens the QR with that place over it.
  { source: `/pay/place/:placeId(${ROW_ID})`, destination: "/wallet/pay?from=:placeId", permanent: true },
  { source: "/pay/place/:placeId", destination: "/wallet/pay", permanent: true },
  { source: "/pay/pick", destination: "/wallet/pay", permanent: true },
  // The Wallet's old query shapes: a friend's gift link and a place's card.
  // They fire only with their query, so the Pay page itself is never shadowed.
  { source: "/wallet", has: [{ type: "query", key: "gift", value: "(?<token>[A-Za-z0-9_-]{1,64})" }], destination: "/wallet/gift/:token", permanent: true },
  { source: "/wallet", has: [{ type: "query", key: "place", value: `(?<id>${ROW_ID})` }], destination: "/wallet/place/:id", permanent: true },
  // Buy Credits is the Pay tab's Prepay sheet.
  { source: "/wallet/buy", destination: "/wallet?tab=prepay", permanent: true },
  // Payment methods are a Me cell; Integrations sit in Settings.
  { source: "/wallet/methods", destination: "/me/methods", permanent: true },
  { source: "/wallet/cards/new", destination: "/me/methods/new", permanent: true },
  { source: "/wallet/cards/:cardId", destination: "/me/methods/:cardId", permanent: true },
  { source: "/me/integrations", destination: "/me/settings/integrations", permanent: true },
  // One Send Gift picker (MESITA-5963): Me's old Gift page is the Wallet's.
  { source: "/me/gift", destination: "/wallet/send", permanent: true },
  // A ticket's detail sits under its plural list.
  { source: "/me/tickets/gift/:giftId", destination: "/me/tickets/gifts/:giftId", permanent: true },
  { source: "/me/tickets/credit/:placeId/:entry", destination: "/me/tickets/credits/:placeId/:entry", permanent: true },
  // A voucher's address is a pick on the place's Offers page (from and
  // rewards ride along in the query).
  { source: "/place/:id/offers/:voucher", destination: "/place/:id/offers?pick=:voucher", permanent: true },
  // VIP is deleted (MESITA-5455): old links to its pages land on Me.
  { source: "/me/vip", destination: "/me", permanent: true },
  { source: "/me/vip/:page(code|agency)", destination: "/me", permanent: true },
  // Onboarding is part of /sign; `next` rides along.
  { source: "/onboard", destination: "/sign", permanent: false },
  // THE ADDRESSES SAY THE PRODUCT'S WORDS (MESITA-4013). The bill was
  // /pay/tab/<id> ("tab" is the bar's word); a Google place opened at
  // /place/open/<gid>; pay-at-a-place and a Loyalty Card were a bare place id
  // beside fixed words. Sent links, an open tab on an old build and the
  // voucher checkout's return (the voucher checkout's return, until
  // MESITA-4016) all arrive on the old shapes; Next carries
  // the query across.
  { source: "/pay/tab/:id", destination: "/wallet/bill/:id", permanent: true },
  // A friend's share of a split bill (MESITA-3695); splitting left with the
  // guest-led tab flow (MESITA-5238).
  { source: "/pay/join/:token", destination: "/wallet", permanent: true },
  // OFFERS LEFT THE PROFILE (MESITA-4379): it was a sheet over the place at
  // /place/<id>?rewards=prepayment|special. Sent links, the sign-in return
  // and an open tab on an old build land on the page; Next carries the
  // query (rewards, from, voucher) across, so the page reads them as before.
  ...["prepayment", "special"].map((value) => ({
    source: "/place/:id",
    has: [{ type: "query" as const, key: "rewards", value }],
    destination: "/place/:id/offers",
    permanent: true,
  })),
  {
    source: "/place/open/:gid",
    destination: "/place/google/:gid",
    permanent: true,
  },
  {
    source: `/pay/:placeId(${ROW_ID})`,
    destination: "/wallet/pay?from=:placeId",
    permanent: true,
  },
  {
    source: `/wallet/:placeId(${ROW_ID})`,
    destination: "/wallet/place/:placeId",
    permanent: true,
  },
  // A place's Story offer page (MESITA-4303) is gone (MESITA-4641): its Offers.
  {
    source: "/place/:id/story",
    destination: "/place/:id/offers",
    permanent: true,
  },
  // A finished Visit's detail sits beside its chip (MESITA-4016).
  {
    source: "/me/tickets/visit/:visitId",
    destination: "/me/tickets/visits/:visitId",
    permanent: true,
  },
  // Explore era (pre-Home). Straight to the Discover default.
  { source: "/explore", destination: "/home/nearby", permanent: true },
  {
    source: "/explore/swipe",
    destination: "/home/nearby",
    permanent: true,
  },
  { source: "/explore/map", destination: "/home/nearby", permanent: true },
  { source: "/explore/add", destination: "/home/nearby", permanent: true },
  {
    source: "/explore/place/:id",
    destination: "/place/:id",
    permanent: true,
  },
  // THE SECOND STAGE (MESITA-2087). Every address that used to hang off the
  // centre tab lands on the Pay tab: the
  // QR place list (/new-visit), THE TICKET (/visit/:id and its /rewards,
  // /pay and /ticket era spellings), Wallet with Buy · Gift · Redeem ·
  // balance and its /credits, /inbox/credits and /new-visit/wallet
  // spellings, the Order tab, and the public gift landing. Each is ONE
  // hop. Deepest sources first so the intent survives a `:param` rewrite.
  {
    source: "/new-visit/wallet/:path*",
    destination: "/wallet",
    permanent: true,
  },
  { source: "/new-visit", destination: "/wallet", permanent: true },
  // The old Wallet tab's children and its other spellings land on the
  // Wallet, Pay's second half (MESITA-3698; on /pay from MESITA-3631).
  { source: "/wallet/balance/:id", destination: "/wallet", permanent: true },
  { source: "/wallet/gift", destination: "/wallet", permanent: true },
  { source: "/wallet/redeem", destination: "/wallet", permanent: true },
  { source: "/credits", destination: "/wallet", permanent: true },
  { source: "/inbox/credits", destination: "/wallet", permanent: true },
  { source: "/inbox/orders", destination: "/wallet", permanent: true },
  { source: "/order", destination: "/wallet", permanent: true },
  { source: "/rewards/ticket/:id", destination: "/wallet", permanent: true },
  { source: "/rewards", destination: "/wallet", permanent: true },
  { source: "/pay/ticket/:id", destination: "/wallet", permanent: true },
  { source: "/pay/tickets/:id", destination: "/wallet", permanent: true },
  { source: "/pay/wallet", destination: "/wallet", permanent: true },
  { source: "/pay/qr", destination: "/wallet", permanent: true },
  { source: "/qr", destination: "/wallet", permanent: true },
  { source: "/ticket/:id", destination: "/wallet", permanent: true },
  { source: "/visit/:id", destination: "/wallet", permanent: true },
  { source: "/gift/:code", destination: "/wallet", permanent: true },
  // Me's Second Stage boxes (MESITA-2087): the class ladder, the Diamond
  // pair and its invite PIN, Plan and the Pro checkout, Visits,
  // Metrics, the Passport, the referral Share deck. The `/me/[tab]`
  // catch-all already 308s a retired ONE-segment /me address onto the
  // hub; the two-segment ones need an entry or they 404.
  { source: "/subscribe", destination: "/me", permanent: true },
  { source: "/subscribe/:plan", destination: "/me", permanent: true },
  // /web's anonymous "Get the app" screen (MESITA-2137): Home, behind the wall.
  { source: "/get-the-app", destination: "/home/nearby", permanent: true },
  // No Class page (MESITA-4709).
  { source: "/me/class", destination: "/me", permanent: true },
  { source: "/me/class/invite", destination: "/me", permanent: true },
  { source: "/me/diamond/invite", destination: "/me", permanent: true },
  { source: "/me/diamond", destination: "/me", permanent: true },
  {
    source: "/me/settings/metrics",
    destination: "/me/settings",
    permanent: true,
  },
  // The Passport (MESITA-2043).
  { source: "/me/passport", destination: "/me/profile", permanent: true },
  // Support (MESITA-2169). Terms and privacy live on Settings.
  { source: "/me/help", destination: "/me/settings", permanent: true },
  // Calendar's own page became Bookings' Calendar tab (MESITA-5201).
  {
    source: "/me/integrations/calendar",
    destination: "/reservations/calendar",
    permanent: true,
  },
  // Me › Transactions became Activity (MESITA-3631) and is Me › Tickets
  // again (MESITA-3855).
  { source: "/me/transactions", destination: ticketsHref(), permanent: true },
  // MESITA-3771: MCP is a perk on Plan. Refunds was Tickets' chip
  // (MESITA-3855) and is a Settings page (MESITA-4402).
  { source: "/me/connector", destination: "/me/plan", permanent: true },
  {
    source: "/me/refunds",
    destination: "/me/settings/refunds",
    permanent: true,
  },
  {
    source: "/me/tickets/refunds",
    destination: "/me/settings/refunds",
    permanent: true,
  },
  // Tickets › Stories and one story's ticket (MESITA-4738/4747) went with
  // Instagram Stories (MESITA-4766): both land on Tickets.
  {
    source: "/me/tickets/stories/:storyId",
    destination: ticketsHref(),
    permanent: true,
  },
  {
    source: "/me/tickets/stories",
    destination: ticketsHref(),
    permanent: true,
  },
  // Gifts split into Gifts-In and Gifts-Out (MESITA-3941) and are one
  // Gifts list again (MESITA-4036): /me/tickets/gifts is live.
  {
    source: "/me/tickets/gifts-in",
    destination: ticketsHref("gifts"),
    permanent: true,
  },
  {
    source: "/me/tickets/gifts-out",
    destination: ticketsHref("gifts"),
    permanent: true,
  },
  // NO /activity ADDRESS REDIRECTS ANYWHERE (Pato, 2026-11-14, MESITA-3862:
  // "KILL THIS ATIVITY LINK"). Activity folded into Me (MESITA-3855); its
  // own addresses are gone, not forwarded. Never add one back here.
  // /share had no link left (MESITA-5444, Pato's gate answer): Me.
  { source: "/share", destination: "/me", permanent: true },
  // The Welcome list left Me with the Welcome voucher (MESITA-6212).
  { source: "/me/welcome", destination: "/me", permanent: false },
  { source: "/invite", destination: "/me", permanent: true },
  // The retired Home hub's leaves (2026-09-01). /home ITSELF went to Places
  // when each tab got its own address (MESITA-2597), and to Nearby since
  // MESITA-5436; /home/social is live again. NOTHING HERE MAY CHAIN
  // THROUGH /discover/map OR /discover/search — both are themselves 308s.
  // PLACES ROLLED A LENS AND REDIRECTED (MESITA-5345); each lens is its own
  // address now (MESITA-5436). Its old ?row=all (Popular) keeps its lens.
  {
    source: "/home/places",
    has: [{ type: "query", key: "row", value: "all" }],
    destination: "/home/popular",
    permanent: true,
  },
  { source: "/home/swipe", destination: "/home/nearby", permanent: true },
  { source: "/home/catalog", destination: "/home/nearby", permanent: true },
  { source: "/home/chat", destination: "/home/nearby", permanent: true },
  { source: "/home/ai", destination: "/home/nearby", permanent: true },
  { source: "/home/favorites", destination: "/home/nearby", permanent: true },
  // The trial Places tabs (MESITA-3658…3680), retired when 1.0 became
  // Places again (MESITA-3684).
  { source: "/home/classic", destination: "/home/nearby", permanent: true },
  { source: "/home/grid", destination: "/home/nearby", permanent: true },
  { source: "/home/rails", destination: "/home/nearby", permanent: true },
  // Places 3.0's own tab is Places since MESITA-3789.
  { source: "/home/rows", destination: "/home/nearby", permanent: true },
  // Search's two addresses under /discover (MESITA-1609 → MESITA-1616),
  // straight to the canonical /search. T7 pins both.
  { source: "/discover/search", destination: "/search", permanent: true },
  { source: "/discover/map", destination: "/search", permanent: true },
  // HOME IS /home (Pato, MESITA-2475). Its old namespace and default pill.
  { source: "/discover", destination: "/home/nearby", permanent: true },
  { source: "/discover/places", destination: "/home/nearby", permanent: true },
  // Catalog's day as Home, Swipe's week as the default, Catalog's own
  // segment (MESITA-1697). Every retired Home address forwards to Home.
  { source: "/discover/home", destination: "/home/nearby", permanent: true },
  {
    source: "/discover/catalog",
    destination: "/home/nearby",
    permanent: true,
  },
  // CATALOG LEFT HOME'S RAIL AGAIN (MESITA-2140).
  {
    source: "/discover/feed",
    destination: "/home/nearby",
    permanent: true,
  },
  // SCROLL (MESITA-2163) AND SWIPE (MESITA-2166) LEFT HOME'S RAIL: Home is
  // Places · Social (MESITA-2401).
  {
    source: "/discover/scroll",
    destination: "/home/nearby",
    permanent: true,
  },
  {
    source: "/discover/swipe",
    destination: "/home/nearby",
    permanent: true,
  },
  // FAVORITES LEFT HOME'S RAIL FOR THE PLACES COLUMN (MESITA-2383).
  {
    source: "/discover/favs",
    destination: "/home/nearby",
    permanent: true,
  },
  // SOCIAL WAS A PAGE (MESITA-2442), THEN A PANE OF HOME (MESITA-2474), AND
  // IS HOME'S SOCIAL TAB NOW (MESITA-2597).
  {
    source: "/discover/social",
    destination: "/home/social",
    permanent: true,
  },
  // CHAT LEFT HOME FOR THE SEARCH TAB (MESITA-2401), THEN LEFT ITS PAGE
  // FOR A POPUP OVER SEARCH (MESITA-4480). Both old addresses land on Search.
  {
    source: "/discover/chat",
    destination: "/search",
    permanent: true,
  },
  {
    source: "/search/chat",
    destination: "/search",
    permanent: true,
  },
  // THE PLACES TEST TAB DIED (MESITA-2405).
  { source: "/places", destination: "/home/nearby", permanent: true },
  // EVERY OLD ADDRESS OF FAVORITES, RESERVATIONS AND NOTIFICATIONS LANDS ON
  // ITS PAGE IN ONE HOP (Activity's chip from MESITA-3688, Me's page
  // again since MESITA-3855; /me/reservations now redirects to
  // /reservations/upcoming, MESITA-5442). Me's own pages (MESITA-2565),
  // /saved (the bar's tab, MESITA-2521), /me/saved (Me's Saved,
  // MESITA-2561), the reservations list's top-level, Bookings and Saved
  // addresses. Next carries a held query across, so a held
  // `?tab=reservations` on the Favorites addresses is matched first and
  // lands on Reservations, as it did through /me/favorites before.
  ...["/saved", "/me/favorites"].map((source) => ({
    source,
    has: [{ type: "query" as const, key: "tab", value: "reservations" }],
    destination: "/reservations/upcoming",
    permanent: true,
  })),
  // Favorites left Activity (MESITA-3723). /me/saved is a live page again
  // (MESITA-5373); /saved and /me/favorites land on it.
  { source: "/saved", destination: "/me/saved", permanent: true },
  { source: "/me/favorites", destination: "/me/saved", permanent: true },
  // Bare /reservations is Bookings' default chip: a 307 (a default may change).
  { source: "/reservations", destination: "/reservations/upcoming", permanent: false },
  { source: "/bookings", destination: "/reservations/upcoming", permanent: true },
  { source: "/saved/reservations", destination: "/reservations/upcoming", permanent: true },
  {
    source: "/saved/reservation/:id",
    destination: "/reservation/:id",
    permanent: true,
  },
  { source: "/saved/place/:id", destination: "/place/:id", permanent: true },
  { source: "/profile", destination: "/me/profile", permanent: true },
  {
    source: "/notifications",
    destination: "/me/notifications",
    permanent: true,
  },
  // /inbox was Activity's first address (MESITA-1626 sent it to Me); it was
  // Activity again (MESITA-3688) and is Me › Notifications (MESITA-3855). /inbox/credits and
  // /inbox/orders sit ABOVE this and point at Pay: Next takes the first match.
  {
    source: "/inbox/:path*",
    destination: "/me/notifications",
    permanent: true,
  },
];

/** The retired surface prefixes (MESITA-3013): /web/x and /mob/x → /x.
 *  Served AFTER the legacy table so a bare legacy source still wins first. */
export const SURFACE_PREFIX_REDIRECTS: Redirect[] = [
  { source: "/:surface(web|mob)", destination: "/", permanent: true },
  {
    source: "/:surface(web|mob)/:path*",
    destination: "/:path*",
    permanent: true,
  },
];
