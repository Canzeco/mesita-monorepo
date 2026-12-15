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

import { callAgent } from "./perplexity.ts";
import {
  addSiteLinks,
  brandFromWebsite,
  candidateLine,
  type Hit,
  ownSiteAmong,
  poolFromHits,
  searchQueries,
} from "./links-pool.ts";
import { type FetchImpl, firecrawlSearch, firecrawlSiteLinks } from "./links-firecrawl.ts";
import { confirmedLink, LINK_FIELDS, type LinkCounts, type LinkField, linkCounts, sameOfficialUrl } from "./links-fields.ts";
import { resolverInput } from "./links-resolver.ts";
import { errorMessage } from "./run-log.ts";
import { completed, failed, type StepReport } from "./steps.ts";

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
