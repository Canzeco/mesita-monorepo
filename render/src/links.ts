// Official links the Google spine did not already have.
// Firecrawl sources, Perplexity selects. Every candidate URL came out of Firecrawl:
// Search in the place's own country, plus the links on the place's own website.
// A chain branch ("Starbucks Biblioteca ITESM MTY II") rarely has an account of its
// own, so the brand is searched too: the website's host label, when the place name
// carries it. The Resolver (the Perplexity Agent the Enrichment page shows) is the
// only selector: it picks one URL per field from candidates that carry their page
// title, description and origin, and anything outside that pool is dropped. Nothing
// is saved unless it picked it. A count of 0 does not search that source. Google's
// own link is context, never a candidate: a pick can replace it and a null leaves it.
// The Scout's identity note, when the job carried a Scout message, tells the
// Resolver which business this is: never the source of a URL.

import { charge, firecrawlCredits, FIRECRAWL_USD_PER_CREDIT } from "./cost.ts";
import { channelFromUrl, type GoogleChannel } from "./channels.ts";
import { callAgent } from "./perplexity.ts";
import { errorMessage } from "./run-log.ts";
import { completed, failed, type StepReport } from "./steps.ts";

export const LINK_FIELDS = [
  "website_url",
  "instagram_url",
  "facebook_url",
  "opentable_url",
  "uber_eats_url",
] as const;

export type LinkField = (typeof LINK_FIELDS)[number];

type LinkCounts = Partial<Record<LinkField, number>>;

// What the Enrichment page ships when a run has no knobs: website 5,
// Instagram 7, Facebook 3, OpenTable 3, Uber Eats 3. Each is capped at 10.
const DEFAULT_COUNTS: Record<LinkField, number> = {
  website_url: 5,
  instagram_url: 7,
  facebook_url: 3,
  opentable_url: 3,
  uber_eats_url: 3,
};

const SEARCH_TERM: Record<LinkField, string> = {
  website_url: "official website",
  instagram_url: "instagram",
  facebook_url: "facebook",
  opentable_url: "opentable",
  uber_eats_url: "uber eats",
};

type FetchImpl = typeof fetch;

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
  if (!channel || channel.key !== (field as GoogleChannel)) return null;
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

/** One Firecrawl result, before it is held to a field's shape. */
type Hit = { url: string; title?: string; description?: string; origin?: string };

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

type DiscoverOptions = {
  name: string;
  city: string | null;
  /** ISO country of the place: Firecrawl searches the US unless told otherwise. */
  country?: string | null;
  /** Google's main type for the place. */
  category?: string | null;
  /** What Google already lists. Its website names a chain's brand and is read for links. */
  google?: Partial<Record<LinkField, string | null>>;
  counts?: LinkCounts;
  preset?: string;
  instructions?: string;
  /** The Scout's identity note on the place, when the Scout ran. */
  context?: string | null;
  firecrawlKey?: string;
  perplexityKey?: string;
  fetchImpl?: FetchImpl;
};

/** The links found, and step 3's outcome: finding nothing is a result, a
 *  vendor that did not answer is a failure. */
export async function discoverLinks(opts: DiscoverOptions): Promise<{
  links: Partial<Record<LinkField, string>>;
  report: StepReport;
}> {
  const firecrawlKey = opts.firecrawlKey?.trim() ?? "";
  const perplexityKey = opts.perplexityKey?.trim() ?? "";
  const counts = linkCounts(opts.counts);
  const missing = LINK_FIELDS.filter((field) => counts[field] > 0);
  if (!missing.length) return { links: {}, report: completed("No link was asked for (all counts are 0).") };
  if (!firecrawlKey || !perplexityKey) {
    console.error("[links] Firecrawl and Perplexity are both required; no new links");
    return { links: {}, report: failed("Render is missing FIRECRAWL_KEY or PERPLEXITY_KEY, so no link was looked for.") };
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const google = opts.google ?? {};
    const website = google.website_url ?? null;
    const brand = brandFromWebsite(opts.name, website);
    const gathered = await gatherPools(fetchImpl, firecrawlKey, opts, brand, missing, counts);
    const pools = gathered.pools;
    const site = website ?? ownSiteAmong(opts.name, pools.website_url ?? []);
    if (site && !gathered.noCredits && missing.some((field) => field !== "website_url")) {
      const origin = website ? `linked from the website Google lists, ${site}` : `linked from ${site}, a search result`;
      addSiteLinks(pools, missing, origin, await firecrawlSiteLinks(fetchImpl, firecrawlKey, site));
    }
    // Google's link alone leaves nothing to choose.
    const judgedFields = missing.filter((field) => (pools[field] ?? []).some((item) => !isGoogles(field, item.url, google)));
    if (!judgedFields.length) {
      if (gathered.noCredits) return { links: {}, report: failed("Firecrawl is out of credits, so no link was looked for.") };
      return gathered.failed === missing.length
        ? { links: {}, report: failed("Firecrawl Search did not answer.") }
        : { links: {}, report: completed("Firecrawl found no candidate links.") };
    }
    const judged = await callAgent({
      apiKey: perplexityKey,
      input: resolverInput(
        {
          name: opts.name,
          city: opts.city,
          category: opts.category ?? null,
          brand,
          context: opts.context?.trim() ?? "",
          listed: Object.fromEntries(judgedFields.flatMap((field) => google[field] ? [[field, google[field]]] : [])),
        },
        Object.fromEntries(judgedFields.map((field) => [field, (pools[field] ?? []).map(candidateLine)])),
      ),
      instructions: opts.instructions?.trim() ||
        "You choose a place's official online channels from the candidates given. A chain branch with no account of its own takes the brand's. Never fabricate a URL.",
      preset: opts.preset?.trim() || "pro-search",
      maxSteps: 10,
      schema: {
        type: "object",
        additionalProperties: false,
        properties: Object.fromEntries(judgedFields.map((field) => [field, { type: ["string", "null"] }])),
        required: judgedFields,
      },
      tag: "links",
      fetchImpl,
    });
    if (!judged) return { links: {}, report: failed("The Resolver did not answer.") };
    if (!judgedFields.some((field) => field in judged.answer)) {
      return { links: {}, report: failed("The Resolver's answer could not be read.") };
    }
    const found: Partial<Record<LinkField, string>> = {};
    for (const field of judgedFields) {
      const pool = (pools[field] ?? []).map((item) => item.url);
      const url = confirmedLink(field, pool, judged.answer[field]);
      if (url && !isGoogles(field, url, google)) found[field] = url;
    }
    const count = Object.keys(found).length;
    const dropped = gathered.lost ? ` ${gathered.lost} search(es) never answered, so this pool is short.` : "";
    return {
      links: found,
      report: completed(`${count ? `Found ${count} new link(s).` : "The Resolver kept no candidate."}${dropped}`),
    };
  } catch (err) {
    const why = errorMessage(err);
    console.error(`[links] ${why.slice(0, 200)}`);
    return { links: {}, report: failed(`Link discovery stopped: ${why.slice(0, 160)}`) };
  }
}

function isGoogles(field: LinkField, url: string, google: Partial<Record<LinkField, string | null>>): boolean {
  const own = google[field];
  return !!own && sameOfficialUrl(own, url);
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

// One search at a time: Firecrawl allows 10 a minute and two places run at once,
// so a burst only earns 429s.
async function gatherPools(
  fetchImpl: FetchImpl,
  apiKey: string,
  place: { name: string; city: string | null; country?: string | null },
  brand: string | null,
  fields: LinkField[],
  counts: Record<LinkField, number>,
): Promise<{ pools: Partial<Record<LinkField, Hit[]>>; failed: number; lost: number; noCredits: boolean }> {
  const pools: Partial<Record<LinkField, Hit[]>> = {};
  let failed = 0;
  let lost = 0;
  for (const field of fields) {
    const hits: Hit[] = [];
    let answered = false;
    for (const query of searchQueries(field, place.name, place.city, brand)) {
      const run = await firecrawlSearch(fetchImpl, apiKey, query, counts[field], place.country ?? null);
      // Every search after this one would be refused too.
      if (run.noCredits) return { pools, failed: fields.length, lost: lost + 1, noCredits: true };
      hits.push(...run.hits);
      if (run.ok) answered = true;
      else lost++;
    }
    pools[field] = poolFromHits(field, hits);
    if (!answered) failed++;
  }
  return { pools, failed, lost, noCredits: false };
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
function addSiteLinks(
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

/** The links on one page of the place's site, read with Firecrawl Scrape. Any
 *  failure is no links. */
async function firecrawlSiteLinks(fetchImpl: FetchImpl, apiKey: string, url: string): Promise<string[]> {
  return await firecrawlPost<string[]>(fetchImpl, apiKey, {
    endpoint: "scrape",
    // Social links live in the footer, which onlyMainContent would drop.
    body: { url, formats: ["links"], onlyMainContent: false, timeout: 25000 },
    timeoutMs: 30000,
    onAnswer: async (res) => {
      if (!res.ok) {
        console.error(`[links] firecrawl scrape ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
        return [];
      }
      const payload = await res.json() as { data?: { links?: unknown; metadata?: { creditsUsed?: unknown } } };
      const used = payload.data?.metadata?.creditsUsed;
      const credits = typeof used === "number" && used >= 0 ? used : 1;
      charge("firecrawl", credits * FIRECRAWL_USD_PER_CREDIT, `scrape ${credits} credits`);
      const links = payload.data?.links;
      return Array.isArray(links) ? links.filter((link): link is string => typeof link === "string") : [];
    },
    onThrow: (why) => {
      console.error(`[links] firecrawl scrape ${why}`);
      return [];
    },
  });
}

/** Firecrawl credits that must remain before a batch starts another wave. The
 *  twin of FIRECRAWL_FLOOR in supabase _shared/enrich/enrich-start.ts, which
 *  gates the start: a place costs about 11 credits, 15 for a chain branch. */
export const FIRECRAWL_FLOOR = 100;

/** Firecrawl's remaining credits, or null when the key is missing or the
 *  answer has none. The same read the start gate makes. */
export async function firecrawlRemainingCredits(
  apiKey: string | undefined,
  fetchImpl: FetchImpl = fetch,
): Promise<number | null> {
  const key = apiKey?.trim() ?? "";
  if (!key) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetchImpl("https://api.firecrawl.dev/v2/team/credit-usage", {
      headers: { Authorization: `Bearer ${key}` },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const body = await res.json() as { data?: Record<string, unknown> };
    const n = body?.data?.remainingCredits ?? body?.data?.remaining_credits;
    return typeof n === "number" && Number.isFinite(n) ? n : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// A minute's window with two places running: a few waits always clear it.
const RATE_LIMIT_ATTEMPTS = 6;

/** How long to wait after a 429: Firecrawl says "please retry after 5s" (10 s
 *  when it does not), plus a second and jitter that keeps two places from
 *  waking in the same instant. */
export function rateLimitWaitMs(body: string): number {
  const seconds = Number(/retry after (\d+)\s*s/i.exec(body)?.[1] ?? 10);
  return (seconds + 1) * 1000 + Math.floor(Math.random() * 1000);
}

type SearchRun = { hits: Hit[]; ok: boolean; noCredits?: boolean };

/** One Firecrawl Search in the place's country. A 402 (no credits) is flagged so
 *  the caller stops searching; any other failure is no hits. */
async function firecrawlSearch(
  fetchImpl: FetchImpl,
  apiKey: string,
  query: string,
  limit: number,
  country: string | null,
): Promise<SearchRun> {
  return await firecrawlPost<SearchRun>(fetchImpl, apiKey, {
    endpoint: "search",
    body: { query, limit, sources: [{ type: "web" }], ...(country ? { country } : {}) },
    timeoutMs: 20000,
    onAnswer: async (res) => {
      if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 200);
        console.error(`[links] firecrawl ${res.status} ${body}`);
        return { hits: [], ok: false, noCredits: res.status === 402 };
      }
      const payload = await res.json();
      const credits = firecrawlCredits(payload, limit);
      charge("firecrawl", credits * FIRECRAWL_USD_PER_CREDIT, `search ${credits} credits`);
      return { hits: hitsFromFirecrawl(payload), ok: true };
    },
    onThrow: (why) => {
      console.error(`[links] firecrawl ${why}`);
      return { hits: [], ok: false };
    },
  });
}

/** One POST to Firecrawl's v2 API. A 429 waits as long as Firecrawl asks and
 *  retries, up to RATE_LIMIT_ATTEMPTS; the last answer, 429 or not, goes to
 *  `onAnswer`. Each attempt has its own deadline, which also covers reading the
 *  body in `onAnswer`. A throw (network, timeout, unreadable body) goes to
 *  `onThrow` with why. */
async function firecrawlPost<T>(
  fetchImpl: FetchImpl,
  apiKey: string,
  call: {
    endpoint: "search" | "scrape";
    body: Record<string, unknown>;
    timeoutMs: number;
    onAnswer: (res: Response) => Promise<T>;
    onThrow: (why: string) => T;
  },
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), call.timeoutMs);
    try {
      const res = await fetchImpl(`https://api.firecrawl.dev/v2/${call.endpoint}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(call.body),
        signal: ctrl.signal,
      });
      if (res.status === 429 && attempt < RATE_LIMIT_ATTEMPTS - 1) {
        await delay(rateLimitWaitMs(await res.text().catch(() => "")));
        continue;
      }
      return await call.onAnswer(res);
    } catch (err) {
      return call.onThrow(ctrl.signal.aborted ? `timeout after ${call.timeoutMs}ms` : errorMessage(err).slice(0, 200));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** The rows of a Firecrawl Search answer, in any of its shapes (`data` as a
 *  list or split by source, or `results`), as hits with a URL. */
export function hitsFromFirecrawl(payload: unknown): Hit[] {
  const data = payload && typeof payload === "object" ? (payload as { data?: unknown; results?: unknown }).data : undefined;
  const results = payload && typeof payload === "object" ? (payload as { results?: unknown }).results : undefined;
  const collect = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
  let rows: unknown[];
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === "object") {
    const nested = data as { web?: unknown; news?: unknown; images?: unknown };
    rows = [...collect(nested.web), ...collect(nested.news), ...collect(nested.images)];
  } else {
    rows = collect(results);
  }
  const text = (value: unknown) => typeof value === "string" ? value : undefined;
  return rows.flatMap((row) => {
    const hit = (row ?? {}) as { url?: unknown; title?: unknown; description?: unknown };
    return typeof hit.url === "string" && hit.url
      ? [{ url: hit.url, title: text(hit.title), description: text(hit.description) }]
      : [];
  });
}

// The console's own wording: buildResolverInput in
// supabase/.../_shared/enrich/enrich-channel-discovery.ts renders this same message,
// pinned by twins.test.ts, so admin Enrichment shows what Perplexity receives.

/** The Scout's identity note as the Resolver's background, or "" without one. */
export function resolverBackground(context: string): string {
  const text = context.trim();
  return text
    ? `Identity note on the place (a guide to the candidates — never the source of a URL):\n${text.slice(0, 600)}\n\n`
    : "";
}

/** The Resolver's whole message: the place, its background, Google's links,
 *  the brand, and each field's candidate lines. */
export function resolverInput(
  place: {
    name: string;
    city: string | null;
    category: string | null;
    brand: string | null;
    context: string;
    listed?: Partial<Record<LinkField, string>>;
  },
  candidates: Partial<Record<LinkField, string[]>>,
): string {
  const where = place.city?.trim() ? ` in ${place.city.trim()}` : "";
  const kind = place.category?.trim() ? ` (category: ${place.category.trim()})` : "";
  const lists = Object.entries(candidates).map(([field, lines]) =>
    `${field} candidates:\n${(lines ?? []).join("\n")}`
  ).join("\n");
  const listed = Object.entries(place.listed ?? {}).map(([field, url]) => `- ${field}: ${url}`).join("\n");
  return `Review and select the official channels for the place "${place.name}"${where}${kind}.\n\n` +
    resolverBackground(place.context) +
    (listed ? `Google already lists these, and they stay when you return null:\n${listed}\n\n` : "") +
    (place.brand
      ? `This place is a location of the "${place.brand}" brand. If it has no account of its own, ` +
        `the brand's account is the answer, preferring this country's.\n\n`
      : "") +
    `Candidate URLs, each with its page title, description and origin when known:\n${lists}\n\n` +
    "Return strict JSON. Each value is one URL from that field's list, or null. Never invent a URL.";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
