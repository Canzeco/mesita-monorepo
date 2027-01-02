import { thisApp } from "@/lib/other-app";
import { readPlaceCode } from "@/lib/place-code";
import { UUID } from "@/lib/uuid";

import { isAppPath } from "./routes";

const WEB_HOSTS = ["mesita.ai", "www.mesita.ai"];
const BUSINESS_HOST = "business.mesita.ai";

/** The web Business app's pages, by their web name: the app's own name
 *  (docs/mobile-app/business-side.md). Team, General and its Reservations
 *  open Settings, whose first page is Team (MESITA-7660); Credits is
 *  Commerce; Reviews is inside Profile; /money is Card payments. */
const BUSINESS_TABS: Record<string, string> = {
  customers: "customers",
  bids: "bids",
  "past-bids": "past-bids",
  views: "views",
  likes: "likes",
  bookings: "bookings",
  bills: "bills",
  visits: "bills",
  vouchers: "vouchers",
  gifts: "gifts",
  money: "card-payments",
  payouts: "payouts",
  advances: "advances",
  profile: "profile",
  reviews: "profile",
  // Loyalty is gone (MESITA-8190): its pages open Payments, as the web's do.
  rewards: "payments",
  premier: "premier",
  // No Onboard page since MESITA-6353: its address opens Payments.
  onboard: "payments",
  payments: "payments",
  credits: "payments",
  card: "card",
  team: "settings",
  general: "settings",
  reservations: "settings",
  settings: "settings",
  // `all` opens Profile (MESITA-7236).
  all: "profile",
  admin: "admin",
};

/** A business.mesita.ai address, as Mesita Business's own page. */
function businessLink(bare: string): string {
  if (bare === "/places" || bare === "/add" || bare === "/account") return `/business${bare}`;
  const claim = bare.match(/^\/claim\/([^/]+)$/);
  if (claim) return `/business/claim/${segment(claim[1])}`;
  // A team invite (MESITA-6944).
  const join = bare.match(/^\/join\/([^/]+)$/);
  if (join) return `/business/join/${segment(join[1])}`;
  // Commerce's, Admin's and Settings' sub-pages (MESITA-7230, MESITA-7260, MESITA-7660), as the app names them.
  const sub = bare.match(/^\/places\/([^/]+)\/(payments|admin|settings)\/([a-z]+)$/);
  if (sub) return `/business/place/${segment(sub[1])}/${sub[2]}/${sub[3]}`;
  const loyalty = bare.match(/^\/places\/([^/]+)\/rewards\/[^/]+$/);
  if (loyalty) return `/business/place/${segment(loyalty[1])}/payments`;
  const page = bare.match(/^\/places\/([^/]+)(?:\/([^/]+))?$/);
  // No page named, or the old Inbox: where the place opens.
  if (page && (!page[2] || page[2] === "inbox")) return `/business/place/${segment(page[1])}`;
  if (page) return `/business/place/${segment(page[1])}/${BUSINESS_TABS[page[2]] ?? "profile"}`;
  return "/business";
}
const GATES = ["update", "onboarding", "open"] as const;

type Link =
  /** `remember`: where to return after sign-in, when it is not `path`. */
  | { kind: "path"; path: string; remember?: string }
  /** A development or preview link that forces a gate, to screenshot it. */
  | { kind: "gate"; gate: (typeof GATES)[number] }
  /** A mesita.ai page this build has no screen for: the browser shows it
   *  (MESITA-6557). Only an https link from outside the app ever is one. */
  | { kind: "browser"; url: string }
  /** Not for the app. */
  | { kind: "ignore" };

/** A path segment as the URL parser left it (percent-encoded), decoded once
 *  and encoded once, so an id lands in its new path or query exactly once. */
function segment(raw: string): string {
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    // A malformed escape: kept as it came, then encoded.
  }
  return encodeURIComponent(value);
}

/** Old web addresses that land on one fixed screen (MESITA-6292). */
const LEGACY: Record<string, string> = {
  // Pay's and the Wallet's retired doors, each on its tab (MESITA-8174).
  "/pay/pick": "/pay/code",
  "/pay/wallet": "/wallet",
  "/pay/qr": "/pay",
  "/qr": "/pay",
  "/wallet/buy": "/pay?tab=prepay",
  // The Buy tab of the phone app until MESITA-8153.
  "/buy": "/pay?tab=prepay",
  "/wallet/gift": "/wallet",
  "/wallet/redeem": "/wallet",
  "/wallet/methods": "/pay/methods",
  "/wallet/cards/new": "/add-card",
  "/new-visit": "/pay",
  "/credits": "/wallet",
  "/inbox/credits": "/wallet",
  "/inbox/orders": "/pay",
  "/order": "/pay",
  "/rewards": "/pay",
  // Find your place left the app (MESITA-7811); without this row `upgrade` reads as a place's id.
  "/place/upgrade": "/search",
  // Me's retired pages, each on the page that took its place.
  "/profile": "/me/profile",
  "/notifications": "/me/notifications",
  "/subscribe": "/me",
  "/share": "/me",
  "/invite": "/me",
  "/me/share": "/me/settings",
  // Codes for Add a place are gone (MESITA-8157): their pages, and /r/<CODE> below.
  "/referrals": "/place/add",
  "/me/partners": "/place/add",
  "/me/referrals": "/place/add",
  "/tickets/referral": "/tickets",
  "/me/passport": "/me/profile",
  "/me/help": "/me/settings",
  // Guests have no Instagram (MESITA-8233).
  "/me/instagram": "/me",
  "/me/settings/metrics": "/me/settings",
  // The guest's paid plan and its connector (docs/future/mesita-one.md).
  "/me/plan": "/me",
  "/me/connector": "/me",
  "/me/transactions": "/tickets",
  "/me/tickets/stories": "/tickets",
  // Mesita makes no refunds (MESITA-7114): a voucher whose money went back is on Tickets.
  "/me/tickets/refunds": "/tickets",
  "/me/refunds": "/tickets",
  "/me/settings/refunds": "/tickets",
  // Reservations live on Me › Reservations (MESITA-6959), the calendars inside Integrations.
  "/me/reservations/past": "/me/reservations",
  "/me/reservations/calendar": "/me/integrations",
  "/me/integrations/calendar": "/me/integrations",
  "/reservations/upcoming": "/me/reservations",
  "/reservations/past": "/me/reservations",
  "/reservations/calendar": "/me/integrations",
  "/saved/reservations": "/me/reservations",
  // Me's web pages under other names (MESITA-6289).
  "/me/settings/integrations": "/me/integrations",
  "/me/methods": "/pay/methods",
  "/me/methods/new": "/add-card",
  "/me/settings/contact": "/me/contact",
  // Home's and Search's retired addresses: Nearby, or Search.
  "/get-the-app": "/?lens=nearby",
  "/places": "/?lens=nearby",
  "/search/chat": "/search",
  "/discover/search": "/search",
  "/discover/map": "/search",
  "/discover/chat": "/search",
  "/discover/social": "/?lens=social",
};

/** Old web addresses with an id, each to its screen (the same table). */
const LEGACY_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^\/pay\/tab\/([^/]+)$/, (m) => `/pay/code?billId=${segment(m[1])}`],
  [/^\/pay\/(join|ticket|tickets)\/[^/]+$/, () => "/pay"],
  [/^\/wallet\/balance\/[^/]+$/, () => "/wallet"],
  [/^\/wallet\/cards\/([^/]+)$/, (m) => `/pay/saved-card?id=${segment(m[1])}`],
  [/^\/new-visit\/wallet(\/.*)?$/, () => "/pay"],
  [/^\/(rewards\/ticket|ticket|visit|gift)\/[^/]+$/, () => "/pay"],
  [/^\/inbox(\/.*)?$/, () => "/me/notifications"],
  [/^\/subscribe\/[^/]+$/, () => "/me"],
  [/^\/r\/[^/]+$/, () => "/place/add"],
  // One ticket by its id (MESITA-5438): a visit, a credit movement, a gift, each its native ticket.
  [/^\/me\/tickets\/visits?\/([^/]+)$/, (m) => `/tickets/visit?id=${segment(m[1])}`],
  [/^\/me\/tickets\/gifts?\/([^/]+)$/, (m) => `/tickets/gift?id=${segment(m[1])}`],
  [/^\/me\/tickets\/credits?\/([^/]+)\/([^/]+)$/, (m) => `/tickets/credit?placeId=${segment(m[1])}&entry=${segment(m[2])}`],
  [/^\/me\/tickets\/stories\/[^/]+$/, () => "/tickets"],
  [/^\/saved\/reservation\/([^/]+)$/, (m) => `/reservations/${segment(m[1])}`],
  [/^\/saved\/place\/([^/]+)$/, (m) => `/place/${segment(m[1])}`],
  [/^\/explore\/place\/([^/]+)$/, (m) => `/place/${segment(m[1])}`],
  [/^\/explore(\/.*)?$/, () => "/?lens=nearby"],
  [/^\/discover(\/.*)?$/, () => "/?lens=nearby"],
  [/^\/place\/open\/([^/]+)$/, (m) => `/place/add-place?gid=${segment(m[1])}`],
  [/^\/place\/([^/]+)\/story$/, (m) => `/place/${segment(m[1])}/offers`],
  // One menu by a name, not a number: the place's menus.
  [/^\/place\/([^/]+)\/menu\/[^/]+$/, (m) => `/place/${segment(m[1])}/menu`],
];

/** The app's own addresses before MESITA-7135, each where it moved with its
 *  query: an older build's notification or a saved link still names them. The
 *  web's /me/tickets is one of them. */
const MOVED: Record<string, string> = {
  "/me/tickets": "/tickets",
  "/me/visit": "/tickets/visit",
  "/me/gift": "/tickets/gift",
  "/me/credit": "/tickets/credit",
  "/me/bid": "/tickets/bid",
  "/pay/receipt": "/tickets/receipt",
  "/me/card": "/pay/methods",
  "/me/add-card": "/add-card",
  "/me/saved-card": "/pay/saved-card",
};

/** A link's `next`, read as a link of its own (old addresses rewritten, no
 *  gate); auth keeps it only if it is a path of this app (rememberTarget). */
function nextOf(url: URL): string | null {
  const next = url.searchParams.get("next");
  const back = next?.startsWith("/") && !next.startsWith("//") ? readLink(next, false) : null;
  return back?.kind === "path" ? back.path : null;
}

/** Where an incoming address goes. A link never acts. Old web addresses are
 *  rewritten here and only here, each to its native screen. One this build
 *  has no screen for opens Home, never a dead end (MESITA-6292), except an
 *  https://mesita.ai link (an app link, MESITA-6557): the guest web is back
 *  (wave J), so the browser shows that page. */
export function readLink(address: string, allowForcedGate: boolean): Link {
  if (thisApp === "business") return readBusinessLink(address, allowForcedGate);
  if (thisApp === "wallet") return readWalletLink(address, allowForcedGate);
  let url: URL;
  try {
    url = new URL(address.startsWith("/") ? `https://mesita.ai${address}` : address);
  } catch {
    return { kind: "path", path: "/" };
  }
  const web = url.protocol === "https:" || url.protocol === "http:";
  // A link from outside on mesita.ai; a bare path (a `next`) is the app's own.
  const fallback = (path: string): Link =>
    web && !address.startsWith("/") ? { kind: "browser", url: url.href } : { kind: "path", path };
  // A Business page is Mesita Business's (docs/mobile-app/two-apps.md): its web.
  if (web && url.hostname === BUSINESS_HOST) return { kind: "browser", url: url.href };
  if (web && !WEB_HOSTS.includes(url.hostname)) return { kind: "ignore" };
  // The dev client's own link carries the bundler's address.
  if (!web && url.hostname === "expo-development-client") return { kind: "path", path: "/" };
  // mesita://place/1 and mesita:///place/1 are the same address.
  const bare = `/${[web ? "" : url.hostname, ...url.pathname.split("/")].filter(Boolean).join("/")}`;
  // Stripe's return from a bank check (@/lib/stripe): Stripe reads it.
  if (bare.startsWith("/stripe-redirect") || bare.startsWith("/safepay")) return { kind: "ignore" };
  // Google's return to the browser sheet (MESITA-5405); the sheet reads it.
  if (bare.startsWith("/auth/callback")) return { kind: "ignore" };
  if (bare.startsWith("/gate/")) {
    const gate = GATES.find((g) => bare === `/gate/${g}`);
    return allowForcedGate && gate ? { kind: "gate", gate } : { kind: "path", path: "/" };
  }
  // The retired /web and /mob prefixes (MESITA-3013): the bare address.
  const surface = bare.match(/^\/(web|mob)(\/.*)?$/);
  if (surface) return surface[2] ? readLink(`${surface[2]}${url.search}`, false) : { kind: "path", path: "/" };
  if (bare === "/home") return { kind: "path", path: `/${url.search}` };
  // The web's old /sign?next=<path> (and /onboard, part of Sign) keeps its
  // return address.
  if (bare === "/sign" || bare === "/onboard") {
    const back = nextOf(url);
    return back ? { kind: "path", path: "/sign-in", remember: back } : { kind: "path", path: "/sign-in" };
  }
  // Old post-sign-in addresses (MESITA-3590): the app signs in by itself,
  // so they go where `next` pointed, or Home.
  if (bare === "/auth/post-signin" || bare === "/auth/clear-session") return { kind: "path", path: nextOf(url) ?? "/" };
  // A friend's gift link (MESITA-5387): the web's /wallet/gift/<token> and
  // its short /g/<token> both open the native
  // claim screen, never the in-app browser.
  const gift = bare.match(/^\/wallet\/gift\/([^/]+)$/) ?? bare.match(/^\/g\/([^/]+)$/);
  if (gift) return { kind: "path", path: `/pay/gift/${segment(gift[1])}${url.search}` };
  // A guarantor's link (MESITA-7125): mesita.ai/guarantor/<key> shows who asks
  // and the text; this hand-off opens the page that signs it.
  const guarantor = bare.match(/^\/guarantor\/([A-Za-z0-9_-]{43})$/);
  if (guarantor) return { kind: "path", path: `/me/guarantor?key=${guarantor[1]}` };
  // The web's Me › Gift is the card picker (MESITA-5428); with an id it is
  // one gift's ticket (MOVED).
  if (bare === "/me/gift" && !url.searchParams.has("id")) return { kind: "path", path: "/wallet/send" };
  if (MOVED[bare]) return { kind: "path", path: MOVED[bare] + url.search };
  // A Google-only place, by its Google id (MESITA-5400): its own
  // Add page, the one a tap on a Google-only result opens (MESITA-7138).
  const placeGoogle = bare.match(/^\/place\/google\/([^/]+)$/);
  if (placeGoogle) return { kind: "path", path: `/place/add-place?gid=${segment(placeGoogle[1])}` };
  // The web's singular reservation detail (MESITA-5400): mobile's own
  // address is the plural list's /reservations/<id>.
  const reservationSingular = bare.match(/^\/reservation\/([^/]+?)(\/reschedule)?\/?$/);
  if (reservationSingular) {
    return { kind: "path", path: `/reservations/${segment(reservationSingular[1])}${reservationSingular[2] ?? ""}${url.search}` };
  }
  // A paid bill's proof (MESITA-5400): the screen reads its id as a query
  // param, not a path segment.
  const payReceipt = bare.match(/^\/(?:pay|wallet)\/receipt\/([^/]+)$/);
  if (payReceipt) return { kind: "path", path: `/tickets/receipt?id=${segment(payReceipt[1])}${url.search ? `&${url.search.slice(1)}` : ""}` };
  // Two old doors still printed on physical table QR codes (MESITA-5400):
  // a place's door opens the QR code screen for it; a bill's door follows
  // that bill directly, the same screen picking it up mid-ticket.
  const payPlace = bare.match(/^\/pay\/place\/([^/]+)$/);
  if (payPlace) return { kind: "path", path: `/pay/code?placeId=${segment(payPlace[1])}` };
  const payBill = bare.match(/^\/(?:pay|wallet)\/bill\/([^/]+)$/);
  if (payBill) return { kind: "path", path: `/pay/code?billId=${segment(payBill[1])}` };
  // The old query shapes of /pay and /wallet
  // (MESITA-6292): a payment, a bill, a place's QR, a gift link, a card.
  if (bare === "/pay" || bare === "/wallet") {
    const q = (key: string) => url.searchParams.get(key) ?? "";
    if (bare === "/pay" && UUID.test(q("payment"))) return { kind: "path", path: `/tickets/receipt?id=${segment(q("payment"))}` };
    if (bare === "/pay" && UUID.test(q("tab"))) return { kind: "path", path: `/pay/code?billId=${segment(q("tab"))}` };
    if (bare === "/pay" && UUID.test(q("place"))) return { kind: "path", path: `/pay/code?placeId=${segment(q("place"))}` };
    if (bare === "/wallet" && /^[A-Za-z0-9_-]{1,64}$/.test(q("gift"))) return { kind: "path", path: `/pay/gift/${q("gift")}` };
    if (bare === "/wallet" && UUID.test(q("place"))) return { kind: "path", path: `/wallet/place/${segment(q("place"))}` };
  }
  // The web's new addresses (MESITA-5438): reservations at
  // /reservations/<chip>, Integrations and ticket chips under Me. Each opens
  // the native screen its old address opened; the chips come before the
  // native /reservations/<id> pattern, which would read "past" as an id.
  // The web's Pay was at /wallet, with its list in ?tab (MESITA-6292).
  if (bare === "/wallet" && url.searchParams.has("tab")) return { kind: "path", path: `/pay${url.search}` };
  // A place's bare id beside /pay or /wallet (MESITA-4013): its QR, its card.
  const payRow = bare.match(/^\/pay\/([^/]+)$/);
  if (payRow && UUID.test(payRow[1])) return { kind: "path", path: `/pay/code?placeId=${segment(payRow[1])}` };
  const walletRow = bare.match(/^\/wallet\/([^/]+)$/);
  if (walletRow && UUID.test(walletRow[1])) return { kind: "path", path: `/wallet/place/${segment(walletRow[1])}` };
  if (bare === "/wallet/pay") {
    const from = url.searchParams.get("from");
    return { kind: "path", path: from ? `/pay/code?placeId=${encodeURIComponent(from)}` : "/pay/code" };
  }
  // The old reservation chips (LEGACY): "past" is never a reservation's id.
  if (LEGACY[bare]) return { kind: "path", path: LEGACY[bare] };
  // A Tickets chip keeps its kind: gifts-in and
  // gifts-out are Gifts; anything else, "all" included, is Visits.
  const ticketKind = bare.match(/^\/me\/tickets\/(vouchers|visits|gifts|gifts-in|gifts-out|all)$/);
  if (ticketKind) {
    const tab = ticketKind[1] === "vouchers" ? "vouchers" : ticketKind[1].startsWith("gifts") ? "gifts" : "visits";
    return { kind: "path", path: `/tickets?tab=${tab}` };
  }
  // Me's web pages under other names (MESITA-6289): one saved card.
  const method = bare.match(/^\/me\/methods\/([^/]+)$/);
  if (method) return { kind: "path", path: `/pay/saved-card?id=${segment(method[1])}` };
  // THE PURCHASES ARE THE APP'S (MESITA-6289): Premier's Upgrade and Add a
  // place's checkout open their native screens, and a Stripe return
  // (?refill=, ?place_create=) rides along for the screen to settle (@/lib/web-return).
  const upgrade = bare.match(/^\/place\/([^/]+)\/upgrade$/);
  if (upgrade) return { kind: "path", path: `/place/${segment(upgrade[1])}/upgrade${url.search}` };
  const reserveWeb = bare.match(/^\/place\/([^/]+)\/reserve$/);
  if (reserveWeb) return { kind: "path", path: `/reserve/${segment(reserveWeb[1])}${url.search}` };
  if (bare === "/search/add/done") return { kind: "path", path: `/place/add-done${url.search}` };
  if (bare === "/search/add") return { kind: "path", path: `/place/add${url.search}` };
  if (bare === "/search/generate") {
    const gid = url.searchParams.get("gid");
    return { kind: "path", path: gid ? `/place/add-place?gid=${encodeURIComponent(gid)}` : "/search" };
  }
  // Home's lenses and a Social member card (MESITA-6289): Home on that lens;
  // the card's event (?person=&kind=&at=) on the native card.
  const homeLens = bare.match(/^\/home\/(nearby|popular|social)$/);
  if (homeLens) return { kind: "path", path: `/?lens=${homeLens[1]}` };
  if (bare === "/home/social/person") {
    const card = new URLSearchParams({
      placeId: url.searchParams.get("person") ?? "",
      kind: url.searchParams.get("kind") ?? "",
      at: url.searchParams.get("at") ?? "",
    });
    return { kind: "path", path: `/social/person?${card.toString()}` };
  }
  // One menu of a place (the web's /place/<id>/menu/<n>): the native viewer.
  const menuOne = bare.match(/^\/place\/([^/]+)\/menu\/(\d+)$/);
  if (menuOne) return { kind: "path", path: `/place/${segment(menuOne[1])}/menu?index=${menuOne[2]}` };
  // The rest of the old web addresses (MESITA-6292).
  for (const [pattern, to] of LEGACY_PATTERNS) {
    const m = bare.match(pattern);
    if (m) return { kind: "path", path: to(m) };
  }
  // A voucher's old address is a pick on the place's Offers, and Offers
  // left the profile (MESITA-4379: /place/<id>?rewards=prepayment|special);
  // the rest of the query rides along, as Next carried it.
  const offersPick = bare.match(/^\/place\/([^/]+)\/offers\/([^/]+)$/);
  if (offersPick) {
    const query = new URLSearchParams(url.search);
    query.set("pick", decodeURIComponent(segment(offersPick[2])));
    return { kind: "path", path: `/place/${segment(offersPick[1])}/offers?${query.toString()}` };
  }
  const placeRewards = bare.match(/^\/place\/([^/]+)$/);
  const rewards = url.searchParams.get("rewards");
  if (placeRewards && (rewards === "prepayment" || rewards === "special")) {
    return { kind: "path", path: `/place/${segment(placeRewards[1])}/offers${url.search}` };
  }
  // The Saved list's old addresses, and its held ?tab=reservations (now Reservations).
  if (bare === "/saved" || bare === "/me/favorites") {
    return { kind: "path", path: url.searchParams.get("tab") === "reservations" ? "/me/reservations" : "/me/saved" };
  }
  // Home's retired lenses: Popular kept its ?row=all, the rest are Nearby.
  if (bare === "/home/places" && url.searchParams.get("row") === "all") return { kind: "path", path: "/?lens=popular" };
  if (bare.startsWith("/home/")) return { kind: "path", path: "/?lens=nearby" };
  // Any other page under Me opens Me (MESITA-6289); anything else this
  // build has no screen for opens Home (MESITA-6292). An app link opens
  // either in the browser instead (MESITA-6557).
  if (bare.startsWith("/me/") && !isAppPath(bare)) return fallback("/me");
  if (!isAppPath(bare)) return fallback("/");
  return { kind: "path", path: bare + url.search };
}

/** MESITA BUSINESS'S LINKS (docs/mobile-app/two-apps.md, MESITA-6832): its
 *  own scheme (`mesita-business://business/place/<id>/bids`), a
 *  business.mesita.ai page by the web's name, and the dev builds' forced
 *  gates and kit. Anything else opens Business's home; a mesita.ai page is
 *  Mesita's, shown in the browser. */
function readBusinessLink(address: string, allowForcedGate: boolean): Link {
  let url: URL;
  try {
    url = new URL(address.startsWith("/") ? `https://${BUSINESS_HOST}${address}` : address);
  } catch {
    return { kind: "path", path: "/business" };
  }
  const web = url.protocol === "https:" || url.protocol === "http:";
  if (web && WEB_HOSTS.includes(url.hostname) && !address.startsWith("/")) return { kind: "browser", url: url.href };
  if (web && url.hostname !== BUSINESS_HOST) return { kind: "ignore" };
  if (!web && url.hostname === "expo-development-client") return { kind: "path", path: "/business" };
  const bare = `/${[web ? "" : url.hostname, ...url.pathname.split("/")].filter(Boolean).join("/")}`.replace(/(.)\/$/, "$1");
  if (bare.startsWith("/stripe-redirect") || bare.startsWith("/auth/callback")) return { kind: "ignore" };
  if (bare.startsWith("/gate/")) {
    const gate = GATES.find((g) => bare === `/gate/${g}`);
    return allowForcedGate && gate ? { kind: "gate", gate } : { kind: "path", path: "/business" };
  }
  // The Business kit's sample page (MESITA-6350): dev and simulator builds only.
  if (bare === "/kit") return { kind: "path", path: allowForcedGate ? "/kit" : "/business" };
  if (bare === "/" || bare === "/business") return { kind: "path", path: "/business" };
  // Loyalty's own pages, gone (MESITA-8190): Bills held its list, Payments took the rest.
  const loyalty = bare.match(/^\/business\/place\/([^/]+)\/(reward-events|rewards)(?:\/[^/]+)?$/);
  if (loyalty) return { kind: "path", path: `/business/place/${segment(loyalty[1])}/${loyalty[2] === "rewards" ? "payments" : "bills"}` };
  // The app's own address, as a push or the other app sends it.
  if (bare.startsWith("/business/")) return { kind: "path", path: isAppPath(bare) ? bare + url.search : "/business" };
  // The web console's address for the same page.
  return { kind: "path", path: businessLink(bare) + url.search };
}

/** Where a link opened by Mesita Wallet goes (MESITA-8063): a place's card
 *  address (mesita.ai/w/<place id>, or rewards.mesita.ai/<place id> on older
 *  paper) opens Add this card, a gift its
 *  claim, and an address of its own itself. Anything else opens the Wallet:
 *  never a browser, a store or the full app. */
function readWalletLink(address: string, allowForcedGate: boolean): Link {
  const home: Link = { kind: "path", path: "/" };
  const place = readPlaceCode(address);
  if (place) return { kind: "path", path: `/place/${place}/add` };
  let url: URL;
  try {
    url = new URL(address.startsWith("/") ? `https://mesita.ai${address}` : address);
  } catch {
    return home;
  }
  const web = url.protocol === "https:" || url.protocol === "http:";
  if (web && !WEB_HOSTS.includes(url.hostname)) return { kind: "ignore" };
  if (!web && url.hostname === "expo-development-client") return home;
  const bare = `/${[web ? "" : url.hostname, ...url.pathname.split("/")].filter(Boolean).join("/")}`;
  if (bare.startsWith("/stripe-redirect") || bare.startsWith("/safepay") || bare.startsWith("/auth/callback")) return { kind: "ignore" };
  if (bare.startsWith("/gate/")) {
    const gate = GATES.find((g) => bare === `/gate/${g}`);
    return allowForcedGate && gate ? { kind: "gate", gate } : home;
  }
  const gift = bare.match(/^\/wallet\/gift\/([^/]+)$/) ?? bare.match(/^\/g\/([^/]+)$/);
  if (gift) return { kind: "path", path: `/pay/gift/${segment(gift[1])}` };
  // Guests have no Instagram (MESITA-8233): its old page is Me.
  if (bare === "/me/instagram") return { kind: "path", path: "/me" };
  return isAppPath(bare) ? { kind: "path", path: bare + url.search } : home;
}
