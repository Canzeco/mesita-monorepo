import { existsSync } from "node:fs";
import { TICKET_KINDS, ticketsHref } from "@/lib/ticket-kinds";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONSUMER_ROUTES,
  isModalContractPath,
  placePath,
  reservationPath,
} from "@/lib/consumer-route-contract";
import { shouldGate } from "@/lib/supabase/middleware";
import {
  consumerAuthDestination,
  safeNextPath,
  withNext,
} from "@/lib/auth-redirect";
import {
  consumerCanBrowse,
  consumerNeedsLastName,
} from "@/lib/consumer-onboarding";
import { LEGACY_REDIRECTS } from "@/lib/legacy-redirects";
import nextConfig from "../../../next.config";

// Routing is contract, not implementation detail: five tabs, flat /me,
// top-level /place and /reservation — see Docs › Apps §A. These tests pin
// the contract, the helpers, the legacy→canonical redirect table, and the
// middleware auth wall so a rename or a "helpful cleanup" can't silently
// break bookmarks, shared place links, or the signed-out gate.
//
// Every retired address (the Second Stage's Visits, the old Wallet tab's
// children, Credits, Orders, Diamond, the Saved and Bookings tabs, …) is a
// redirect SOURCE here and nothing else: no key, no helper, no page.

const SHELL = join(__dirname, "..", "..", "app", "(shell)");

type Redirect = {
  source: string;
  destination: string;
  has?: Array<{ type: string; key?: string; value?: string }>;
};

/** Next's matcher, reduced to what this table uses: `:name` is ONE segment,
 *  `:name*` is ZERO OR MORE (path-to-regexp's `*` modifier — `/inbox/:path*`
 *  catches bare `/inbox` too, which is why an exact `/inbox` row beneath it
 *  would never fire and why "exactly one entry" is the wrong invariant; it is
 *  also why the live /wallet's rows are `/wallet/:tab`, never `:path*`). */
function matches(source: string, address: string): boolean {
  const re = source
    .split("/")
    .slice(1)
    .map((seg) =>
      /^:[A-Za-z]+\*$/.test(seg)
        ? "(?:/[^/]+)*"
        : /^:[A-Za-z]+$/.test(seg)
          ? "/[^/]+"
          : /^:[A-Za-z]+\(.+\)$/.test(seg)
            ? // `:name(regex)`: one segment that must match the group.
              `/(?:${seg.slice(seg.indexOf("(") + 1, -1)})`
            : `/${seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
    )
    .join("");
  return new RegExp(`^${re}$`).test(address);
}

/** The entry Next would fire for `address` — the FIRST match, as it does. */
function firstRedirect(
  table: Redirect[],
  address: string,
): Redirect | undefined {
  // A row with `has` fires only when the address holds that query, as Next
  // fires it; these sample addresses hold none (MESITA-4379's
  // `/place/:id?rewards=` rows must not read as shadowing the place).
  const [path, query = ""] = address.split("?");
  const held = new URLSearchParams(query);
  return table.find(
    (r) =>
      matches(r.source, path!) &&
      (r.has ?? []).every((h) => h.key !== undefined && held.get(h.key) === h.value),
  );
}

/** A legacy prefix (`/visit/`) stands for a `:param` entry; give it a sample
 *  id so the matcher can see it. A plain address is itself. */
function sampleAddress(legacy: string): string {
  return legacy.endsWith("/") ? `${legacy}sample` : legacy;
}

/** Every address the contract says RENDERS, with `:id` where a page takes
 *  one. The redirect table may point here and nowhere else. */
function liveAddresses(): Set<string> {
  return new Set([
    CONSUMER_ROUTES.onboard,
    CONSUMER_ROUTES.search,
    CONSUMER_ROUTES.home,
    CONSUMER_ROUTES.homePopular,
    CONSUMER_ROUTES.homeSocial,
    CONSUMER_ROUTES.pay,
    `${CONSUMER_ROUTES.payPlace.prefix}:id`,
    `${CONSUMER_ROUTES.payBill.prefix}:id`,
    `${CONSUMER_ROUTES.payReceipt.prefix}:id`,
    CONSUMER_ROUTES.wallet,
    `${CONSUMER_ROUTES.walletPlace.prefix}:id`,
    `${CONSUMER_ROUTES.walletGift.prefix}:token`,
    CONSUMER_ROUTES.share,
    CONSUMER_ROUTES.me,
    // Each kind of ticket is its own path (MESITA-3855).
    ...TICKET_KINDS.map(ticketsHref),
    `${CONSUMER_ROUTES.visit.prefix}:id`,
    `${CONSUMER_ROUTES.credit.prefix}:id/:id`,
    `${CONSUMER_ROUTES.gift.prefix}:id`,
    ...Object.values(CONSUMER_ROUTES.mePages),
    `${CONSUMER_ROUTES.place.prefix}:id`,
    // A place's Offers page, where its retired Story page lands (MESITA-4641).
    `${CONSUMER_ROUTES.place.prefix}:id/offers`,
    `${CONSUMER_ROUTES.placeGoogle.prefix}:id`,
    `${CONSUMER_ROUTES.reservation.prefix}:id`,
  ]);
}

describe("CONSUMER_ROUTES (canonical surface map)", () => {
  it("pins the exact canonical route map", () => {
    expect(CONSUMER_ROUTES).toEqual({
      onboard: "/onboard",
      // The Sign tab (MESITA-4246): sign-in and onboarding on one page.
      sign: "/sign",
      // Search's OWN top-level route (MESITA-1616) — not nested under
      // /discover. See the legacy block below for the /discover/search entry
      // that replaced it as a redirect source.
      search: "/search",
      // HOME IS THREE TABS, EACH AN ADDRESS (MESITA-2597, MESITA-5436). Bare
      // /home, /home/places and /discover are in the legacy block now.
      home: "/home/nearby",
      homePopular: "/home/popular",
      homeSocial: "/home/social",
      place: { prefix: "/place/" },
      placeGoogle: { prefix: "/place/google/" },
      reservation: { prefix: "/reservation/" },
      // The Pay tab; each money object has its address under it (MESITA-3614).
      pay: "/pay",
      // Pay Bill's place picker (MESITA-4232).
      payPick: "/pay/pick",
      payCode: "/pay/code",
      payPlace: { prefix: "/pay/place/" },
      payBill: { prefix: "/pay/bill/" },
      // A friend's share of a split bill (MESITA-3695).
      payReceipt: { prefix: "/pay/receipt/" },
      // Under Me › Tickets (MESITA-3855).
      visit: { prefix: "/me/tickets/visits/" },
      credit: { prefix: "/me/tickets/credit/" },
      gift: { prefix: "/me/tickets/gift/" },
      // Pay's second half (MESITA-3698).
      wallet: "/wallet",
      walletPlace: { prefix: "/wallet/place/" },
      walletGift: { prefix: "/wallet/gift/" },
      // Add a card, its own page (MESITA-4092).
      walletAddCard: "/wallet/cards/new",
      walletMethods: "/wallet/methods",
      // Buy Credits and Send Gift pick a place first (MESITA-4096).
      walletBuy: "/wallet/buy",
      walletSend: "/wallet/send",
      // No Activity tab (MESITA-3855). Share is a page again (MESITA-3867).
      share: "/share",
      // The Me hub and its boxes, each a route. NO diamond / diamondInvite /
      // settingsMetrics / visits — those are redirect sources in `legacy`
      // below.
      me: "/me",
      mePages: {
        profile: "/me/profile",
        instagram: "/me/instagram",
        phone: "/me/phone",
        vip: "/me/vip",
        vipCode: "/me/vip/code",
        vipAgency: "/me/vip/agency",
        plan: "/me/plan",
        gift: "/me/gift",
        // Activity's chips as Me's pages (MESITA-3855).
        notifications: "/me/notifications",
        reservations: "/me/reservations",
        reservationsCalendar: "/me/reservations/calendar",
        tickets: "/me/tickets",
        settings: "/me/settings",
        settingsContact: "/me/settings/contact",
        settingsRefunds: "/me/settings/refunds",
        settingsFeedback: "/me/settings/feedback",
        integrations: "/me/integrations",
        // Saved, a page of its own again (MESITA-5373).
        saved: "/me/saved",
      },
      legacy: {
        profile: "/profile",
        invite: "/invite",
        homeRoot: "/home",
        homePlaces: "/home/places",
        homeAi: "/home/ai",
        homeClassic: "/home/classic",
        homeGrid: "/home/grid",
        homeRails: "/home/rails",
        homeRows: "/home/rows",
        discover: "/discover",
        discoverPlaces: "/discover/places",
        discoverSearch: "/discover/search",
        discoverMap: "/discover/map",
        discoverHome: "/discover/home",
        discoverCatalog: "/discover/catalog",
        discoverScroll: "/discover/scroll",
        discoverSwipe: "/discover/swipe",
        discoverFavs: "/discover/favs",
        discoverSocial: "/discover/social",
        discoverChat: "/discover/chat",
        // Ask AI left its page for a popup over Search (MESITA-4480).
        searchChat: "/search/chat",
        places: "/places",
        // The Second Stage tab and everything under it. All land on `pay`.
        newVisit: "/new-visit",
        newVisitWallet: "/new-visit/wallet",
        visitPrefix: "/visit/",
        walletBalancePrefix: "/wallet/balance/",
        walletGiftTab: "/wallet/gift",
        // Claim Gift's code page; a gift is a link only (MESITA-4223).
        walletRedeem: "/wallet/redeem",
        credits: "/credits",
        inboxCredits: "/inbox/credits",
        order: "/order",
        inboxOrders: "/inbox/orders",
        giftClaimPrefix: "/gift/",
        rewards: "/rewards",
        rewardsTicketPrefix: "/rewards/ticket/",
        payTicketPrefix: "/pay/ticket/",
        payTicketsPrefix: "/pay/tickets/",
        payWallet: "/pay/wallet",
        payQr: "/pay/qr",
        ticketPrefix: "/ticket/",
        qr: "/qr",
        // The bill and the Google place before MESITA-4013.
        payTabPrefix: "/pay/tab/",
        payJoinPrefix: "/pay/join/",
        placeOpenPrefix: "/place/open/",
        meTicketsVisitPrefix: "/me/tickets/visit/",
        // Me's Second Stage boxes. All land on `me` (Metrics on Settings,
        // the Passport on Profile).
        meClass: "/me/class",
        meClassInvite: "/me/class/invite",
        meDiamond: "/me/diamond",
        meDiamondInvite: "/me/diamond/invite",
        meSettingsMetrics: "/me/settings/metrics",
        mePassport: "/me/passport",
        meHelp: "/me/help",
        meIntegrationsCalendar: "/me/integrations/calendar",
        meTransactions: "/me/transactions",
        meConnector: "/me/connector",
        meRefunds: "/me/refunds",
        meTicketsGiftsIn: "/me/tickets/gifts-in",
        meTicketsGiftsOut: "/me/tickets/gifts-out",
        meTicketsRefunds: "/me/tickets/refunds",
        placeStory: "/place/:id/story",
        meTicketsStories: "/me/tickets/stories",
        meTicketsStoryPrefix: "/me/tickets/stories/",
        subscribe: "/subscribe/premium",
        getTheApp: "/get-the-app",
        discoverFeed: "/discover/feed",
        notifications: "/notifications",
        inboxMine: "/inbox/my-activity",
        inboxGlobal: "/inbox/global-activity",
        inboxMineTab: "/inbox/mine",
        inboxGlobalTab: "/inbox/global",
        reservations: "/reservations",
        bookings: "/bookings",
        savedReservations: "/saved/reservations",
        saved: "/saved",
        // Me's Favorites page (MESITA-2565 → MESITA-3688).
        meFavorites: "/me/favorites",
        // No /activity: killed (MESITA-3862). No /share: live (MESITA-3867).
        savedReservationPrefix: "/saved/reservation/",
        savedPlacePrefix: "/saved/place/",
      },
    });
  });

  // Nothing in the legacy block may be a live address: a redirect whose
  // source is a page shadows the page, and every gate stays green.
  it("names no live address in the legacy block", () => {
    const live = liveAddresses();
    for (const [key, value] of Object.entries(CONSUMER_ROUTES.legacy)) {
      const address = value.endsWith("/") ? `${value}:id` : value;
      expect(live.has(address), `legacy.${key} = ${value} is a live page`).toBe(
        false,
      );
    }
  });
});

describe("the legacy block and the redirect table are one set", () => {
  // Every retired address a guest could still hold — a bookmark, an old push,
  // a QR printed last month — is caught by next.config and lands, in ONE hop,
  // on a page the contract says renders. FIRST match, as Next fires it: the
  // `/inbox/:path*` catch-all also covers `/inbox/credits`, and the specific
  // entry wins only because it sits above — the full-table pin below holds
  // that order.
  it("catches every legacy address and lands it on a live page", async () => {
    const table = await nextConfig.redirects!();
    const live = liveAddresses();

    for (const [key, value] of Object.entries(CONSUMER_ROUTES.legacy)) {
      const hit = firstRedirect(table, sampleAddress(value));
      expect(hit, `legacy.${key} (${value}) has no redirect`).toBeDefined();

      // One hop: the destination renders. (`:id` on both sides lines up — a
      // param destination is a param page; a `?tab=` query picks a tab of
      // the page, MESITA-2521.)
      const dest = hit!.destination.split("?")[0].replace(/:[A-Za-z]+/g, ":id");
      expect(
        live.has(dest),
        `legacy.${key} → ${hit!.destination} is not a page`,
      ).toBe(true);
    }
  });

  it("answers /reservations from the table, not a page (MESITA-2475)", () => {
    expect(existsSync(join(SHELL, "reservations", "page.tsx"))).toBe(false);
  });

  // The other direction: every SOURCE the table catches is spoken for in the
  // contract, so a retired address cannot be forwarded by a stray entry nobody
  // can find from the route map. Sources with a `:param` are checked by their
  // prefix; the `:path*` catch-alls stand for the exact entries beside them.
  it("every redirect source is a legacy address, or a Home/Explore-era alias", async () => {
    const table = LEGACY_REDIRECTS;
    const legacy = Object.values(CONSUMER_ROUTES.legacy) as string[];
    // Addresses that predate the contract's legacy block and are pinned by
    // value in the table test below rather than by key.
    const ALIASES = ["/explore", "/home/", "/subscribe", "/inbox", "/saved/"];
    // The two bare place ids renamed by MESITA-4013 (/pay/<placeId>,
    // /wallet/<placeId>): a `:param(regex)` that takes a Mesita id only, so
    // they have no prefix the legacy block could name.
    const BARE_PLACE_IDS = ["/pay/:placeId(", "/wallet/:placeId("];
    // A live page's old query ask (MESITA-4379: the place's `?rewards=` is
    // the Offers page now). Fires only with that query (`has`), so the page
    // itself is never shadowed (the shadow test above).
    const QUERY_ASKS = ["/place/:id"];
    const spokenFor = (source: string, has?: unknown[]) => {
      if (BARE_PLACE_IDS.some((b) => source.startsWith(b))) return true;
      if (has?.length && QUERY_ASKS.includes(source)) return true;
      const exact = source.replace(/\/:[A-Za-z]+\*?$/, "/");
      if (legacy.includes(source)) return true;
      if (source.includes(":") && legacy.includes(exact)) return true;
      if (source.includes(":") && legacy.includes(exact.replace(/\/$/, "")))
        return true;
      return ALIASES.some((a) =>
        a.endsWith("/")
          ? source.startsWith(a)
          : source === a || source.startsWith(`${a}/`),
      );
    };
    expect(
      table.filter((r) => !spokenFor(r.source, r.has)).map((r) => r.source),
    ).toEqual([]);
  });

  // Pay is the ONE live address every Second Stage spelling lands on. If it
  // ever becomes a source itself, the tab 308s on every tap and the page
  // never renders — and nothing but this line notices.
  it("never lists /pay, a tab, as a redirect source", async () => {
    const table = await nextConfig.redirects!();
    expect(table.find((r) => r.source === CONSUMER_ROUTES.pay)).toBeUndefined();
    expect(firstRedirect(table, CONSUMER_ROUTES.pay)).toBeUndefined();
    // Every live address, in fact.
    for (const address of liveAddresses()) {
      const concrete = address.replace(/:id$/, "sample");
      expect(
        firstRedirect(table, concrete),
        `${address} is shadowed`,
      ).toBeUndefined();
    }
  });
});

describe("path helpers", () => {
  it("builds detail paths from ids/slugs", () => {
    expect(placePath("abc-123")).toBe("/place/abc-123");
    expect(reservationPath("r1")).toBe("/reservation/r1");
  });

  it("keeps every Me box page out of the modal contract", () => {
    for (const href of Object.values(CONSUMER_ROUTES.mePages)) {
      expect(isModalContractPath(href), href).toBe(false);
    }
  });
});

describe("isModalContractPath (intercepted detail overlays)", () => {
  const modal = [
    "/place/abc",
    "/saved/place/abc", // legacy — redirects, but still intercepts first
    "/reservation/r1",
    "/saved/reservation/r1", // legacy
  ];
  const notModal = [
    "/",
    "/onboard",
    "/home",
    "/home/nearby",
    "/home/popular",
    "/home/social",
    "/discover/places",
    "/discover/social",
    "/search",
    "/search/chat", // Ask AI, its own page (MESITA-3991)
    "/search/chat/x",
    "/pay",
    "/reservations",
    "/me",
    "/me/profile",
    "/me/instagram",
    "/me/plan",
    "/me/connector",
    "/me/transactions",
    "/me/cards",
    "/me/refunds",
    "/me/notifications",
    "/me/reservations",
    "/me/favorites",
    "/me/saved",
    "/me/settings",
    "/me/help", // retired; 308s to Settings before it could intercept
    // Second Stage spellings 308 before they could ever intercept.
    "/new-visit",
    "/visit/t1",
    "/wallet",
    "/order",
    "/me/diamond",
    "/inbox/mine",
    "/subscribe/premium",
  ];

  it.each(modal)("%s renders as a modal", (p) => {
    expect(isModalContractPath(p)).toBe(true);
  });

  it.each(notModal)("%s is a plain surface", (p) => {
    expect(isModalContractPath(p)).toBe(false);
  });
});

describe("next.config redirects (static legacy → canonical, 308)", () => {
  it("pins the full redirect table", async () => {
    const redirects = LEGACY_REDIRECTS;
    // A Mesita row id: all the bare-id forwards take (MESITA-4013).
    const rowId =
      "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
    expect(redirects).toEqual([
      // The addresses renamed to the product's words (MESITA-4013).
      { source: "/pay/tab/:id", destination: "/pay/bill/:id", permanent: true },
      { source: "/pay/join/:token", destination: "/pay", permanent: true },
      // Offers left the profile for its own page (MESITA-4379).
      ...["prepayment", "special"].map((value) => ({
        source: "/place/:id",
        has: [{ type: "query", key: "rewards", value }],
        destination: "/place/:id/offers",
        permanent: true,
      })),
      {
        source: "/place/open/:gid",
        destination: "/place/google/:gid",
        permanent: true,
      },
      {
        source: `/pay/:placeId(${rowId})`,
        destination: "/pay/place/:placeId",
        permanent: true,
      },
      {
        source: `/wallet/:placeId(${rowId})`,
        destination: "/wallet/place/:placeId",
        permanent: true,
      },
      {
        source: "/place/:id/story",
        destination: "/place/:id/offers",
        permanent: true,
      },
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
      // THE SECOND STAGE (MESITA-2087): every address that hung off the
      // centre tab lands on Pay in ONE hop. Deepest sources first.
      {
        source: "/new-visit/wallet/:path*",
        destination: "/pay",
        permanent: true,
      },
      { source: "/new-visit", destination: "/pay", permanent: true },
      {
        source: "/wallet/balance/:id",
        destination: "/pay",
        permanent: true,
      },
      { source: "/wallet/gift", destination: "/pay", permanent: true },
      { source: "/wallet/redeem", destination: "/pay", permanent: true },
      { source: "/credits", destination: "/pay", permanent: true },
      { source: "/inbox/credits", destination: "/pay", permanent: true },
      { source: "/inbox/orders", destination: "/pay", permanent: true },
      { source: "/order", destination: "/pay", permanent: true },
      { source: "/rewards/ticket/:id", destination: "/pay", permanent: true },
      { source: "/rewards", destination: "/pay", permanent: true },
      { source: "/pay/ticket/:id", destination: "/pay", permanent: true },
      { source: "/pay/tickets/:id", destination: "/pay", permanent: true },
      { source: "/pay/wallet", destination: "/pay", permanent: true },
      { source: "/pay/qr", destination: "/pay", permanent: true },
      { source: "/qr", destination: "/pay", permanent: true },
      { source: "/ticket/:id", destination: "/pay", permanent: true },
      { source: "/visit/:id", destination: "/pay", permanent: true },
      { source: "/gift/:code", destination: "/pay", permanent: true },
      // Me's Second Stage boxes. The `/me/[tab]` catch-all already 308s a
      // retired ONE-segment /me address onto the hub; the two-segment ones
      // need an entry or they 404.
      { source: "/subscribe", destination: "/me", permanent: true },
      { source: "/subscribe/:plan", destination: "/me", permanent: true },
      { source: "/get-the-app", destination: "/home/nearby", permanent: true },
      { source: "/me/class", destination: "/me", permanent: true },
      { source: "/me/class/invite", destination: "/me", permanent: true },
      { source: "/me/diamond/invite", destination: "/me", permanent: true },
      { source: "/me/diamond", destination: "/me", permanent: true },
      {
        source: "/me/settings/metrics",
        destination: "/me/settings",
        permanent: true,
      },
      { source: "/me/passport", destination: "/me/profile", permanent: true },
      { source: "/me/help", destination: "/me/settings", permanent: true },
      {
        source: "/me/integrations/calendar",
        destination: "/me/reservations/calendar",
        permanent: true,
      },
      {
        source: "/me/transactions",
        destination: "/me/tickets",
        permanent: true,
      },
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
      {
        source: "/me/tickets/stories/:storyId",
        destination: "/me/tickets",
        permanent: true,
      },
      {
        source: "/me/tickets/stories",
        destination: "/me/tickets",
        permanent: true,
      },
      {
        source: "/me/tickets/gifts-in",
        destination: "/me/tickets/gifts",
        permanent: true,
      },
      {
        source: "/me/tickets/gifts-out",
        destination: "/me/tickets/gifts",
        permanent: true,
      },
      { source: "/invite", destination: "/me", permanent: true },
      // The retired Home hub's leaves (2026-09-01), and bare /home since each
      // tab got its own address (MESITA-2597). /home itself was live
      // (MESITA-2475). Never through /discover/map or /discover/search,
      // which are themselves 308s below.
      { source: "/home", destination: "/home/nearby", permanent: true },
      {
        source: "/home/places",
        has: [{ type: "query", key: "row", value: "all" }],
        destination: "/home/popular",
        permanent: true,
      },
      { source: "/home/places", destination: "/home/nearby", permanent: true },
      { source: "/home/swipe", destination: "/home/nearby", permanent: true },
      { source: "/home/catalog", destination: "/home/nearby", permanent: true },
      { source: "/home/chat", destination: "/home/nearby", permanent: true },
      { source: "/home/ai", destination: "/home/nearby", permanent: true },
      {
        source: "/home/favorites",
        destination: "/home/nearby",
        permanent: true,
      },
      { source: "/home/classic", destination: "/home/nearby", permanent: true },
      { source: "/home/grid", destination: "/home/nearby", permanent: true },
      { source: "/home/rails", destination: "/home/nearby", permanent: true },
      { source: "/home/rows", destination: "/home/nearby", permanent: true },
      // Search's two addresses under /discover (MESITA-1609 → 1616).
      { source: "/discover/search", destination: "/search", permanent: true },
      { source: "/discover/map", destination: "/search", permanent: true },
      // HOME IS /home (MESITA-2475): its old namespace and default pill.
      { source: "/discover", destination: "/home/nearby", permanent: true },
      {
        source: "/discover/places",
        destination: "/home/nearby",
        permanent: true,
      },
      // Catalog's day as Home, Swipe's week as the default, Catalog's own
      // segment (MESITA-1697), and Catalog's /discover/feed itself, off the
      // rail again (MESITA-2140). All land on Home.
      {
        source: "/discover/home",
        destination: "/home/nearby",
        permanent: true,
      },
      {
        source: "/discover/catalog",
        destination: "/home/nearby",
        permanent: true,
      },
      {
        source: "/discover/feed",
        destination: "/home/nearby",
        permanent: true,
      },
      // Scroll (MESITA-2163) and Swipe (MESITA-2166), off the rail.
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
      {
        source: "/discover/favs",
        destination: "/home/nearby",
        permanent: true,
      },
      {
        source: "/discover/social",
        destination: "/home/social",
        permanent: true,
      },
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
      { source: "/places", destination: "/home/nearby", permanent: true },
      // Every old Favorites, Reservations and Notifications address lands on
      // its Me page in one hop (MESITA-3688, MESITA-3855). A held ?tab=reservations
      // on the Favorites addresses lands on Reservations, matched first.
      {
        source: "/saved",
        has: [{ type: "query", key: "tab", value: "reservations" }],
        destination: "/me/reservations",
        permanent: true,
      },
      {
        source: "/me/favorites",
        has: [{ type: "query", key: "tab", value: "reservations" }],
        destination: "/me/reservations",
        permanent: true,
      },
      // Favorites left Activity (MESITA-3723): Home's Saved row has them.
      { source: "/saved", destination: "/me/saved", permanent: true },
      { source: "/me/favorites", destination: "/me/saved", permanent: true },
      {
        source: "/reservations",
        destination: "/me/reservations",
        permanent: true,
      },
      {
        source: "/bookings",
        destination: "/me/reservations",
        permanent: true,
      },
      {
        source: "/saved/reservations",
        destination: "/me/reservations",
        permanent: true,
      },
      {
        source: "/saved/reservation/:id",
        destination: "/reservation/:id",
        permanent: true,
      },
      {
        source: "/saved/place/:id",
        destination: "/place/:id",
        permanent: true,
      },
      { source: "/profile", destination: "/me/profile", permanent: true },
      {
        source: "/notifications",
        destination: "/me/notifications",
        permanent: true,
      },
      // /inbox is Me › Notifications (MESITA-3855; Activity from MESITA-3688).
      // /inbox/credits and /inbox/orders sit ABOVE this and point at Pay.
      {
        source: "/inbox/:path*",
        destination: "/me/notifications",
        permanent: true,
      },
    ]);
  });

  // The one redirect that carries logic stays a server page (not in
  // next.config): /me/[tab] → /me (+ query), the retired one-segment boxes.
});

// KILLED, NOT FORWARDED (Pato, 2026-11-14, MESITA-3862: "KILL THIS ATIVITY
// LINK"): no redirect catches any /activity address.
describe("/activity is gone", () => {
  it("no redirect source catches an /activity address", async () => {
    const table = await nextConfig.redirects!();
    for (const address of [
      "/activity",
      "/activity/notifications",
      "/activity/visit/t1",
      "/activity/credit/p1/voucher.1",
    ]) {
      expect(firstRedirect(table, address), address).toBeUndefined();
    }
    expect(existsSync(join(SHELL, "activity"))).toBe(false);
  });
});

describe("middleware auth wall (shouldGate)", () => {
  const walled = [
    "/me",
    "/me/anything",
    // Pay is a tab: a signed-out tap gets the edge redirect with its own
    // `next`, like every other personal surface.
    "/pay",
    "/wallet",
    // Buy Credits' place list (MESITA-4096); it was a legacy 308 to /wallet.
    "/wallet/buy",
    "/reservations",
    "/reservation/r1",
    "/inbox/mine",
    "/inbox/global",
    // Every personal shell tab is walled at the edge (MESITA-3013).
    "/home",
    // Ask is a paid model call (MESITA-4246).
    "/search/chat",
    "/place/abc/reserve",
  ];
  // ANONYMOUS MODE (MESITA-4246): Home, Social, Search, a place and Sign
  // open with no session. The kill switch walls them again.
  const openToAnonymous = ["/home/nearby", "/home/popular", "/home/social", "/search", "/place/abc", "/sign"];

  it.each(openToAnonymous)("%s is open to an anonymous visitor", (p) => {
    expect(shouldGate(p)).toBe(false);
  });

  it.each(openToAnonymous.filter((p) => p !== "/sign"))("%s is walled again with ANONYMOUS_BROWSE=off", (p) => {
    expect(shouldGate(p, false)).toBe(true);
  });
  // "Ungated at middleware" — NOT "public". Everything under app/(shell) is
  // still walled by that layout's own getUser() check. Only "/" and
  // "/onboard" are reachable signed-out.
  const ungatedAtMiddleware = [
    "/",
    "/discover/places", // 308s to /home/places
    "/discover/social", // 308s to /home/social (MESITA-2597)
    "/discover/chat", // 308s to /search (MESITA-4480)
    "/discover/favs", // 308s to Home (MESITA-2383)
    "/onboard",
    // Not gated but also unreachable as pages — next.config 308s them to a
    // canonical destination that IS gated.
    "/new-visit",
    "/visit/t1",
    "/order",
    "/gift/1234567890",
    "/qr",
    "/rewards",
    "/rewards/ticket/t1",
    "/profile",
    "/notifications",
    "/ticket/t1",
    "/invite",
    "/subscribe",
    "/subscribe/premium",
  ];

  it.each(walled)("%s requires a session", (p) => {
    expect(shouldGate(p)).toBe(true);
  });

  it.each(ungatedAtMiddleware)("%s passes middleware ungated", (p) => {
    expect(shouldGate(p)).toBe(false);
  });

  it("does not gate by loose prefix (“/mesita” is not “/me”)", () => {
    expect(shouldGate("/mesita")).toBe(false);
    expect(shouldGate("/payments")).toBe(false);
  });
});

// The destination a guest opened has to survive three hops — the auth wall,
// /auth/post-signin, and /onboard — or a shared place link silently becomes
// "welcome to the home tab". These pin the plumbing and the open-redirect
// guard that every hop shares.
describe("?next= threading (safeNextPath / withNext)", () => {
  it("accepts in-app paths, with params", () => {
    expect(safeNextPath("/place/abc")).toBe("/place/abc");
    expect(safeNextPath("/place/abc?ref=ig")).toBe("/place/abc?ref=ig");
  });

  it("rejects anything that could leave our origin", () => {
    for (const hostile of [
      "//evil.com",
      "https://evil.com",
      "http://evil.com",
      "evil.com",
      // A browser reads a backslash as a slash (MESITA-4246).
      "/\\evil.com",
      "%2F%2Fevil.com",
      "/%2F/evil.com",
      "/%5Cevil.com",
      "/ok\tx",
      "",
      undefined,
      null,
    ]) {
      expect(safeNextPath(hostile)).toBeNull();
    }
  });

  it("appends an encoded next, or nothing when there's no safe target", () => {
    expect(withNext("/onboard", "/place/abc?ref=ig")).toBe(
      "/onboard?next=%2Fplace%2Fabc%3Fref%3Dig",
    );
    expect(withNext("/onboard", null)).toBe("/onboard");
    expect(withNext("/onboard", "//evil.com")).toBe("/onboard");
  });

  it("survives the wall → post-signin → onboard round trip", () => {
    // (shell) gate on a signed-out deep link…
    const wall = withNext("/", "/place/abc?ref=ig");
    expect(wall).toBe("/?next=%2Fplace%2Fabc%3Fref%3Dig");
    // …root page hands it to post-signin…
    const afterAuth = consumerAuthDestination(
      new URL(wall, "https://mesita.ai").searchParams.get("next") ?? undefined,
    );
    expect(afterAuth).toBe("/auth/post-signin?next=%2Fplace%2Fabc%3Fref%3Dig");
    // …which parks it on /onboard for an unfinished profile…
    const target = new URL(afterAuth, "https://mesita.ai").searchParams.get(
      "next",
    );
    expect(withNext(CONSUMER_ROUTES.onboard, target)).toBe(
      "/onboard?next=%2Fplace%2Fabc%3Fref%3Dig",
    );
    // …and the form finally lands on the original link.
    expect(safeNextPath(target)).toBe("/place/abc?ref=ig");
  });
});

describe("consumer onboarding gates", () => {
  const complete = {
    first_name: "Ana",
    last_name: "Ruiz",
    birth_year: 1995,
    sex: "female",
  };

  // What the Reserve page renders its one extra field from.
  it("flags the last name as the only field a booking surface asks for", () => {
    expect(consumerNeedsLastName(complete)).toBe(false);
    expect(consumerNeedsLastName({ ...complete, last_name: null })).toBe(true);
    expect(consumerNeedsLastName({ ...complete, last_name: "" })).toBe(true);
  });

  it("treats a missing profile as past neither gate", () => {
    expect(consumerCanBrowse(null)).toBe(false);
    expect(consumerCanBrowse(undefined)).toBe(false);
  });
});
