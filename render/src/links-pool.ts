// Each field's candidate pool: the searches behind it, the hits held to the
// field's shape, the brand and own site a name points to, the site's links first.

import { type LinkField, sameOfficialUrl, validateLink } from "./links-fields.ts";

const SEARCH_TERM: Record<LinkField, string> = {
  website_url: "official website",
  instagram_url: "instagram",
  facebook_url: "facebook",
  opentable_url: "opentable",
  uber_eats_url: "uber eats",
};

/** One Firecrawl result, before it is held to a field's shape. */
export type Hit = { url: string; title?: string; description?: string; origin?: string };

const BEHIND_A_POST = "the account behind a post in the results";

// Most social results are posts, not profiles. A post's URL names who posted it
// (facebook.com/Page/posts/1): that account is a candidate, and its title and
// description describe the post, so the Resolver is told.
function isDeepSocialPath(field: LinkField, raw: string): boolean {
  if (field !== "instagram_url" && field !== "facebook_url") return false;
  try {
    return new URL(raw).pathname.split("/").filter(Boolean).length > 1;
  } catch {
    return false;
  }
}

/** One field's candidates: the hits in that field's shape, one per official
 *  URL, a post's account marked as such. */
export function poolFromHits(field: LinkField, hits: Hit[]): Hit[] {
  const out: Hit[] = [];
  for (const hit of hits) {
    const url = validateLink(field, hit.url);
    if (!url) continue;
    const candidate = isDeepSocialPath(field, hit.url) ? { ...hit, url, origin: BEHIND_A_POST } : { ...hit, url };
    const seen = out.findIndex((item) => sameOfficialUrl(item.url, url));
    if (seen < 0) out.push(candidate);
    // The profile's own result says more about it than a post of its did.
    else if (out[seen].origin === BEHIND_A_POST && candidate.origin !== BEHIND_A_POST) out[seen] = candidate;
  }
  return out;
}

/** One candidate as the Resolver reads it: URL, origin, title, description. */
export function candidateLine(candidate: Hit): string {
  const clip = (value: string | undefined, max: number) => value?.replace(/\s+/g, " ").trim().slice(0, max) ?? "";
  const title = clip(candidate.title, 100);
  const description = clip(candidate.description, 160);
  return `- ${candidate.url}` +
    (candidate.origin ? ` [${candidate.origin}]` : "") +
    (title ? ` — "${title}"` : "") +
    (description ? ` — ${description}` : "");
}

/** The brand a chain branch belongs to: the website's first host label
 *  (starbucks.com.mx → "starbucks") when the place's name carries it. A host the
 *  name does not carry (a group site, a link page) names no brand. */
export function brandFromWebsite(name: string, website: string | null): string | null {
  if (!website) return null;
  let label: string;
  try {
    label = new URL(website).hostname.toLowerCase().replace(/^www\./, "").split(".")[0] ?? "";
  } catch {
    return null;
  }
  const fold = (value: string) =>
    value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^a-z0-9]/g, "");
  const key = fold(label);
  const whole = fold(name);
  if (key.length < 4 || !whole.includes(key) || whole === key) return null;
  return label;
}

// The name without a branch's tail: "Taquería Orinoco ( TEC )" → "Taquería
// Orinoco", "Hello Kitty Burgerland - Park Point" → "Hello Kitty Burgerland".
function coreName(name: string): string {
  const core = name.replace(/\([^)]*\)/g, " ").split(/\s[-–—|]\s/)[0].replace(/\s+/g, " ").trim();
  return core || name.trim();
}

/** The searches behind one field's pool. Measured on 20 real places, a second
 *  search per social source added no pick its first did not find, and Firecrawl
 *  allows 10 a minute. Instagram's name + city finds the profile; Facebook's own
 *  site does, on the name without a branch's tail. A chain branch adds its brand's. */
export function searchQueries(field: LinkField, name: string, city: string | null, brand: string | null): string[] {
  const join = (...parts: (string | null)[]) => parts.map((part) => part?.trim()).filter(Boolean).join(" ");
  const first = field === "facebook_url"
    ? `${join(coreName(name), city)} site:facebook.com`
    : `${join(name, city)} ${SEARCH_TERM[field]}`;
  const social = field === "instagram_url" || field === "facebook_url";
  return brand && social ? [first, join(brand, city, SEARCH_TERM[field])] : [first];
}

// Words that name a kind of place or join a name, never one place. Twin of the
// list foursquareQueries drops (supabase _shared/enrich/foursquare-places.ts).
const GENERIC_NAME_WORDS = new Set([
  "taqueria", "tacos", "restaurante", "restaurant", "bar", "cafe", "coffee", "cocina", "grill", "kitchen",
  "food", "comida", "cantina", "pizzeria", "pizza", "casa", "the", "los", "las", "del", "and",
  "club", "lounge", "bistro", "mariscos", "burger", "burgers", "sushi", "bakery", "panaderia",
]);

/** With no website from Google, the search's first result whose host carries a
 *  distinctive word of the name is the site worth reading. A generic word
 *  ("tacos", "cafe") is in every other host, so it never counts. Any other host
 *  names no one. */
export function ownSiteAmong(name: string, pool: Hit[]): string | null {
  const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  const words = fold(name).split(/[^a-z0-9]+/).filter((word) => word.length >= 4 && !GENERIC_NAME_WORDS.has(word));
  for (const { url } of pool) {
    try {
      const host = fold(new URL(url).hostname).replace(/[^a-z0-9.]/g, "");
      if (words.some((word) => host.includes(word))) return url;
    } catch {
      continue;
    }
  }
  return null;
}

// The site's links go first in each pool, keeping what a search said about them.
// A website's links never answer website_url: they point away from it.
export function addSiteLinks(
  pools: Partial<Record<LinkField, Hit[]>>,
  fields: LinkField[],
  origin: string,
  links: string[],
): void {
  for (const field of fields) {
    if (field === "website_url") continue;
    const rest = pools[field] ?? [];
    const fromSite = poolFromHits(field, links.map((url) => ({ url, origin }))).map((own) => ({
      ...rest.find((item) => sameOfficialUrl(item.url, own.url)),
      ...own,
      // A link on the site's own post is still the site's link.
      origin,
    }));
    pools[field] = [...fromSite, ...rest.filter((item) => !fromSite.some((own) => sameOfficialUrl(own.url, item.url)))];
  }
}
