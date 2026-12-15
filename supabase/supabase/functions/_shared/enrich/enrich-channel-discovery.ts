// The Resolver's prompt — "Review & Select Links" (MESITA-197). The Enricher on
// Render (render/src/links.ts) runs the Firecrawl gather and the Perplexity
// select. This file keeps the Resolver's instructions, which enrich-start.ts
// sends to Render, and the per-place message template admin Crenup renders
// (crenup-prompts.ts).
//
// SCOPE — CHANNELS ONLY. The Resolver resolves the place's OWN online channel
// URLs. It does NOT discover phone or email: those come from Mesita input or
// the Google Places identity spine, never from a web search.

export type ChannelField =
  | "website_url"
  | "instagram_url"
  | "facebook_url"
  | "opentable_url"
  | "uber_eats_url";

// Channels the discovery pass actively searches for. TripAdvisor / Yelp are
// RETIRED product-wide (same posture as TikTok) — not discovered, not
// persisted; their columns stay dormant.
export const CHANNEL_FIELDS: ChannelField[] = [
  "website_url",
  "instagram_url",
  "facebook_url",
  "opentable_url",
  "uber_eats_url",
];

// Exported so admin Crenup can RENDER it (crenup-prompts.ts → the console). The
// console shows this exact constant, so what an operator reads is what the
// vendor receives — a second copy could drift, this cannot.
export const RESOLVER_INSTRUCTIONS =
  "You choose a place's official online channels. For each field you get candidate " +
  "URLs, each with its page title, description and where it was found, and you have " +
  "web access to check them. For each field return one candidate, or null. Never " +
  "return a URL that is not in that field's list.\n\n" +
  "Who the place is. The message names the place, its city and its kind of business, " +
  "and may carry an identity note: its neighbourhood or building, its brand or group, " +
  "other names, and namesakes elsewhere. A candidate must match on name, city and kind " +
  "of business. A similar name in another city or country, or a different kind of " +
  "business, is null. The identity note guides you through the candidates and is never " +
  "a source of a URL; an account it names counts only when a candidate matches it.\n\n" +
  "Evidence, strongest first. " +
  "1. A candidate linked from the website Google lists, and the same handle on the " +
  "website and on another channel. " +
  "2. A profile whose own name, bio or address is this place in this city. " +
  "3. A search result alone. " +
  "A website is evidence only when it is the place's or its brand's. A mall, group, " +
  "magazine or directory page links its own accounts. A site found by search may be " +
  "another business with a similar name. A group page may list one account per branch: " +
  "take the one for this city. A candidate marked as the account behind a post is " +
  "whoever posted it; its title and description describe the post, so it counts only " +
  "when the account's own name is this place.\n\n" +
  "Branch or brand. Prefer this location's own account over a parent group's or " +
  "another branch's. When this location has none (a branch of a chain or franchise, a " +
  "kiosk, a counter inside a campus, mall, hospital or airport), the brand's main " +
  "account IS this place's channel, this country's first. Between several official " +
  "accounts of the same place, take the current one with the most followers.\n\n" +
  "Each field. " +
  "website_url is the place's or brand's own site, never an article, review, ranking, " +
  "guide, directory, aggregator or delivery page. " +
  "instagram_url and facebook_url are profiles or pages, never a post or a video. " +
  "opentable_url and uber_eats_url must be this place's page, or its brand's in this " +
  "city.\n\n" +
  "When the message says Google already lists a link for a field, return null to keep " +
  "it. Replace it only when it is an article, review, ranking, guide, directory, " +
  "aggregator or delivery page, another business or a parent group's page, and a " +
  "candidate is this place's own. For a field Google does not list, return null only " +
  "when no candidate is this place or its brand.\n\n" +
  "Return only strict JSON matching the schema. Never fabricate a URL.";

// The per-place message. Pure and exported so crenup-prompts.ts can render the
// REAL template with sentinel values — the console never re-types this prose.
// The Enricher on Render sends this same text (resolverInput in
// render/src/links-resolver.ts), pinned by render/src/twins.test.ts.
export function buildResolverInput(
  place: {
    name: string;
    city: string | null;
    category: string | null;
    brand: string | null;
    context: string;
    listed?: Partial<Record<ChannelField, string>>;
  },
  candidates: Partial<Record<ChannelField, string[]>>,
): string {
  const where = place.city?.trim() ? ` in ${place.city.trim()}` : "";
  const kind = place.category?.trim() ? ` (category: ${place.category.trim()})` : "";
  const lists = Object.entries(candidates).map(([field, lines]) =>
    `${field} candidates:\n${(lines ?? []).join("\n")}`
  ).join("\n");
  const context = place.context.trim();
  const listed = Object.entries(place.listed ?? {}).map(([field, url]) => `- ${field}: ${url}`).join("\n");
  return `Review and select the official channels for the place "${place.name}"${where}${kind}.\n\n` +
    (context ? `Identity note on the place (a guide to the candidates — never the source of a URL):\n${context.slice(0, 600)}\n\n` : "") +
    (listed ? `Google already lists these, and they stay when you return null:\n${listed}\n\n` : "") +
    (place.brand
      ? `This place is a location of the "${place.brand}" brand. If it has no account of its own, ` +
        `the brand's account is the answer, preferring this country's.\n\n`
      : "") +
    `Candidate URLs, each with its page title, description and origin when known:\n${lists}\n\n` +
    "Return strict JSON. Each value is one URL from that field's list, or null. Never invent a URL.";
}
