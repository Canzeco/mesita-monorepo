// priceLevelFromGoogle + PRICE_LADDERS: twin of supabase
// _shared/enrich/enrich-google-basics-normalizers.ts, pinned by twins.test.ts.
// Google's websiteUri is one link. It is not always the place's own site:
// Instagram, Facebook, OpenTable, and the delivery apps show up there too.
// WhatsApp stays off the write. It is an operator field.

export type GoogleChannel =
  | "website_url"
  | "instagram_url"
  | "facebook_url"
  | "opentable_url"
  | "uber_eats_url";

const NOT_A_WEBSITE =
  /(^|\.)(rappi|doordash|grubhub|postmates|seamless|ubereats|didifood|google|bing|duckduckgo|wikipedia|foursquare|linkedin|youtube|linktr|beacons|menudo|tripadvisor|yelp|tiktok|twitter|x|threads|reddit|resy|didi|sindelantal)\./;

const NOT_A_WEBSITE_HOSTS = ["goo.gl", "youtu.be", "bio.link"];

/** Google's `priceRange`: per person, `units` a decimal string. */
export type GooglePriceRange = {
  startPrice?: { currencyCode?: string; units?: string };
  endPrice?: { currencyCode?: string; units?: string };
};

// THE RANGE FEEDS THE $$ (Pato, MESITA-2860: "include price range in $$$$
// stuff"): many places carry no `priceLevel` but do carry Google's numeric
// range ("MX$100–200"). The start price per person picks the level; a
// currency with no ladder here gives none. Tune the ladders, nothing else.
const PRICE_LADDERS: Record<string, [number, number, number]> = {
  MXN: [200, 400, 1000],
  USD: [10, 20, 50],
};

function priceLevelFromRange(
  range: GooglePriceRange | undefined,
): number | null {
  const start = range?.startPrice ?? range?.endPrice;
  const ladder = PRICE_LADDERS[start?.currencyCode?.toUpperCase() ?? ""];
  const units = Number(start?.units);
  if (!ladder || !Number.isFinite(units) || units < 0) return null;
  const step = ladder.findIndex((ceiling) => units < ceiling);
  return step === -1 ? 4 : step + 1;
}

/** Google's price level as Mesita's 1–4; with no level, read off the range. */
export function priceLevelFromGoogle(
  value: string | undefined,
  range?: GooglePriceRange,
): number | null {
  switch (value) {
    case "PRICE_LEVEL_FREE":
    case "PRICE_LEVEL_INEXPENSIVE":
      return 1;
    case "PRICE_LEVEL_MODERATE":
      return 2;
    case "PRICE_LEVEL_EXPENSIVE":
      return 3;
    case "PRICE_LEVEL_VERY_EXPENSIVE":
      return 4;
    default:
      return priceLevelFromRange(range);
  }
}

/** Which channel field a URL belongs to, and its canonical form: an Instagram
 *  profile or Facebook page rebuilt from its handle, anything else without its
 *  hash or trailing slash. A post whose URL names its account
 *  (facebook.com/Page/posts/1) gives that account; one that does not
 *  (instagram.com/p/…), a WhatsApp link or a host that is no channel
 *  (NOT_A_WEBSITE) is null. */
export function channelFromUrl(
  raw: string | undefined,
): { key: GoogleChannel; url: string } | null {
  const url = canonical(raw);
  if (!url) return null;
  const host = bareHost(url);
  if (!host) return null;

  const instagram = instagramProfile(url);
  if (instagram) return { key: "instagram_url", url: instagram };
  if (onDomain(host, "instagram.com")) return null;

  const facebook = facebookPage(url);
  if (facebook) return { key: "facebook_url", url: facebook };
  if (onDomain(host, "facebook.com") || onDomain(host, "fb.com")) return null;

  if (onDomain(host, "wa.me") || onDomain(host, "whatsapp.com")) return null;
  if (OPENTABLE_HOSTS.some((item) => onDomain(host, item))) return { key: "opentable_url", url };
  if (onDomain(host, "ubereats.com")) return { key: "uber_eats_url", url };
  // MESITA-4569: X, Threads, Reddit, Resy and DiDi Food are no channel
  // (NOT_A_WEBSITE keeps them out of website_url).
  if (NOT_A_WEBSITE.test(host) || NOT_A_WEBSITE_HOSTS.some((item) => onDomain(host, item))) return null;
  return { key: "website_url", url };
}

/** `host` is `domain` or one of its subdomains. */
function onDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

// OpenTable's own registrable domains. A host that merely starts with
// "opentable." (opentable.evil.com) is not OpenTable.
const OPENTABLE_HOSTS = [
  "opentable.com",
  "opentable.com.mx",
  "opentable.co.uk",
  "opentable.ca",
  "opentable.ie",
  "opentable.de",
  "opentable.es",
  "opentable.nl",
  "opentable.co.jp",
  "opentable.com.au",
  "opentable.sg",
  "opentable.ae",
  "opentable.com.hk",
];

function canonical(raw: string | undefined): string | null {
  const text = raw?.trim() ?? "";
  if (!text.startsWith("https://") && !text.startsWith("http://")) return null;
  try {
    const url = new URL(text);
    url.hash = "";
    if (url.pathname.length > 1 && url.pathname.endsWith("/"))
      url.pathname = url.pathname.slice(0, -1);
    return url.toString();
  } catch {
    return null;
  }
}

function bareHost(url: string): string | null {
  try {
    return new URL(url).hostname
      .toLowerCase()
      .replace(/^www\./, "")
      .replace(/^m\./, "");
  } catch {
    return null;
  }
}

/** Path words that are Instagram pages, not profiles. Twin: _shared/integrations/apify/apify.ts
 *  INSTAGRAM_RESERVED, pinned by twins.test.ts. */
export const INSTAGRAM_RESERVED: readonly string[] = [
  "p", "reel", "reels", "explore", "stories", "tv", "accounts", "about", "developer", "directory", "legal", "popular", "web",
];

function instagramProfile(url: string): string | null {
  const host = bareHost(url);
  if (!host || !onDomain(host, "instagram.com")) return null;
  let first: string | undefined;
  try {
    first = new URL(url).pathname.split("/")[1];
  } catch {
    return null;
  }
  const handle = (first ?? "").replace(/^@/, "").trim();
  if (!handle) return null;
  if (INSTAGRAM_RESERVED.includes(handle.toLowerCase())) return null;
  return `https://www.instagram.com/${handle}`;
}

/** Path words that are Facebook features, not pages. */
const FACEBOOK_RESERVED = new Set([
  "photo.php", "photo", "photos", "watch", "events", "event", "videos", "video", "reel", "reels",
  "story.php", "stories", "sharer", "sharer.php", "login", "pages", "groups", "marketplace", "media",
  "people", "help", "policies", "permalink.php", "search", "hashtag", "p", "share", "public", "places",
  "plugins", "dialog", "tr",
]);

function facebookPage(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  // A locale subdomain (es-la.facebook.com) is the same site.
  const host = bareHost(url)?.replace(/^[a-z]{2}-[a-z]{2}\./, "") ?? "";
  if (!onDomain(host, "facebook.com") && host !== "fb.com") return null;
  const segment = parsed.pathname.split("/").filter(Boolean)[0];
  if (!segment) return null;
  if (segment.toLowerCase() === "profile.php") {
    const id = parsed.searchParams.get("id");
    return id && /^\d+$/.test(id)
      ? `https://www.facebook.com/profile.php?id=${id}`
      : null;
  }
  if (FACEBOOK_RESERVED.has(segment.toLowerCase())) return null;
  return `https://www.facebook.com/${segment}`;
}
