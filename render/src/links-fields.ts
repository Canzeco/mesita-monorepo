// The five link fields, their candidate counts, and the URL rules every link
// step shares: a field's shape, one official URL's identity, a kept pick.

import { channelFromUrl } from "./channels.ts";

export const LINK_FIELDS = [
  "website_url",
  "instagram_url",
  "facebook_url",
  "opentable_url",
  "uber_eats_url",
] as const;

export type LinkField = (typeof LINK_FIELDS)[number];

export type LinkCounts = Partial<Record<LinkField, number>>;

// What the Enrichment page ships when a run has no knobs: website 5,
// Instagram 7, Facebook 3, OpenTable 3, Uber Eats 3. Each is capped at 10.
const DEFAULT_COUNTS: Record<LinkField, number> = {
  website_url: 5,
  instagram_url: 7,
  facebook_url: 3,
  opentable_url: 3,
  uber_eats_url: 3,
};

/** Candidates per field's search: the knob when it is a number (0 to 10),
 *  else DEFAULT_COUNTS. */
export function linkCounts(counts?: LinkCounts): Record<LinkField, number> {
  const out = { ...DEFAULT_COUNTS };
  if (!counts) return out;
  for (const field of LINK_FIELDS) {
    const value = counts[field];
    if (typeof value === "number" && Number.isFinite(value)) {
      out[field] = Math.max(0, Math.min(10, Math.floor(value)));
    }
  }
  return out;
}

/** `raw` in the field's shape (an OpenTable /r/ page, an Uber Eats store, a
 *  profile rather than a post), canonical and without trackers; else null. */
export function validateLink(field: LinkField, raw: string): string | null {
  const channel = channelFromUrl(raw);
  if (!channel || channel.key !== field) return null;
  if (field === "opentable_url") {
    try {
      const path = new URL(channel.url).pathname;
      if (!path.startsWith("/r/")) return null;
    } catch {
      return null;
    }
  }
  if (field === "uber_eats_url" && !channel.url.includes("/store/")) return null;
  // Search results carry trackers (?srsltid=, ?utm_source=). Facebook's ?id= is
  // kept: channels.ts builds that URL itself.
  if (field === "website_url" || field === "opentable_url" || field === "uber_eats_url") {
    const clean = new URL(channel.url);
    clean.search = "";
    return clean.toString();
  }
  return channel.url;
}

/** Host and path, ignoring www and a trailing slash. Query strings are not
 *  identity: a tracking parameter must not make a sourced URL look new. The one
 *  exception is Facebook's profile.php, whose page is its id parameter. */
export function sameOfficialUrl(a: string, b: string): boolean {
  try {
    const left = new URL(a);
    const right = new URL(b);
    const host = (value: URL) => value.hostname.toLowerCase().replace(/^www\./, "");
    const path = (value: URL) => {
      const base = value.pathname.replace(/\/$/, "").toLowerCase() || "/";
      return base === "/profile.php" ? `${base}?id=${value.searchParams.get("id") ?? ""}` : base;
    };
    return host(left) === host(right) && path(left) === path(right);
  } catch {
    return false;
  }
}

/** The Resolver's pick, kept only when it is one of the URLs Firecrawl returned. */
export function confirmedLink(field: LinkField, pool: string[], answer: unknown): string | null {
  if (typeof answer !== "string") return null;
  const picked = answer.trim();
  if (!picked || picked.toLowerCase() === "null") return null;
  const valid = validateLink(field, picked);
  if (!valid) return null;
  return pool.find((item) => sameOfficialUrl(item, valid)) ?? null;
}
