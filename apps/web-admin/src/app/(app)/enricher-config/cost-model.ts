import type { SynthesisQuality } from "@/lib/synthesis-quality";
import {
  apifyMapsUsd,
  FACEBOOK_PAGE_USD,
  FIRECRAWL_SCRAPE_USD,
  FIRECRAWL_SEARCH_USD,
  PERPLEXITY_AGENT_USD,
} from "@/app/(app)/cost/prices";
import type { CrenupSettings } from "./crenup-guards";
import { money as moneyText } from "@/lib/format";

// Cost estimate — the pure model behind the calculator + the inline cost card.
//
// Per-call USD rate card, sourced from each provider's PUBLISHED price list
// (verified 2026-07-07). The only copy: the enricher's own rate card left
// with the stage path (MESITA-2424). Approximate — enough to compare
// configurations and bound spend, not for billing. Each line carries a label, a per-place cost, a duration and a
// stage; the Estimate card lists the active lines.
//
// Sources: the vendor rates the Cost page bills come from cost/prices.ts, one
// rate card for both pages:
//   • Google Maps Platform (Places API New, first volume tier): Place Details
//     Enterprise+Atmosphere $25/1k · Place Photo $7/1k · Time Zone $5/1k.
//   • Apify Free (pay-per-event): compass/crawler-google-places per place,
//     details and review (apifyMapsUsd) · instagram-profile-scraper $2.60/1k ·
//     instagram-post-scraper $2.70/1k · facebook-pages-scraper $12/1k pages.
//   • Firecrawl: FIRECRAWL_SEARCH_USD per /search, FIRECRAWL_SCRAPE_USD per
//     website scrape.
//   • Perplexity Agent: PERPLEXITY_AGENT_USD per Scout or Resolver call.
//   • OpenAI: gpt-6-luna for vision, sorting and synthesis (estimated).
export const COST_RATES = {
  // Google — Places API (New), Place Details. Field mask requests reviews +
  // editorialSummary + generativeSummary + reviewSummary → billed at the
  // Enterprise+Atmosphere SKU ($25/1k), NOT Pro ($17/1k).
  googleDetails: 0.025,
  googlePhoto: 0.007, // Place Photo (New) media fetch, $7/1k, per photo
  googleTimezone: 0.005, // Time Zone API, $5/1k
  // Apify Google Maps is priced per event in cost/prices.ts (place + details +
  // each review). A flat $0.30 here was not that bill (MESITA-4518).
  apifyInstagramProfile: 0.0026, // IG profile scraper, $2.60/1k results
  apifyInstagramPost: 0.0027, // IG post scraper, $2.70/1k results, per post pulled
  apifyInstagramVerify: 0.01, // identity check: Perplexity fallback + 2nd scrape (worst case)
  apifyFacebook: FACEBOOK_PAGE_USD, // FB pages scraper, Free plan $12/1k pages
  firecrawlSearch: FIRECRAWL_SEARCH_USD, // one channel-discovery search
  firecrawlScrape: FIRECRAWL_SCRAPE_USD, // one website scrape
  perplexityAgent: PERPLEXITY_AGENT_USD, // one Scout or Resolver call
  visionEfficient: 0.0007, // gpt-6-luna vision, one image (estimated from $0.10/$0.50 per 1M)
  sort: 0.001, // gpt-6-luna text sort / short judge
  synthEfficient: 0.0015, // gpt-6-luna synthesis, reasoning none (estimated)
} as const;

// The five link-discovery channels, in config order. Each channel with a
// candidate count > 0 fires one Firecrawl Search; a 0 disables it.
const LINK_CHANNELS = [
  "website",
  "instagram",
  "facebook",
  "opentable",
  "ubereats",
] as const;
export type LinkChannel = (typeof LINK_CHANNELS)[number];
export type LinkCounts = Record<LinkChannel, number>;

// Rough wall-clock seconds per step. The gather steps overlap (the enricher
// fires them with Promise.all), so the per-place total uses the stage model
// (pre + max(gather) + post), NOT the column sum.
const TIME_RATES = {
  googleBasics: 3, // Places Details + photo media + timezone
  apifyGoogleMaps: 45, // Apify reviews + images — the slow one
  discoverySearch: 6, // Firecrawl search across channels
  discoveryAgent: 5, // Perplexity Agent (SERP / validate)
  apifyInstagram: 25, // Apify IG profile + posts run
  apifyFacebook: 15, // Apify FB run
  visionEfficient: 1.0, // gpt-6-luna vision / image (estimated)
  sort: 3, // text sort
  synthEfficient: 6, // gpt-6-luna synthesis (estimated)
} as const;

// Vision describes every analyzed image CONCURRENTLY (the enricher fires the
// whole analyze pool at once). Up to 40 run in flight; the analyze caps top
// out at 40 (Google ≤10 + Instagram ≤30, crenup-guards.ts), so every config is
// one round — analysis time ≈ one describe, not N of them.
const VISION_CONCURRENCY = 40;

/** A dollar estimate with its currency, three decimals: "US$0.004" (MESITA-5829). */
export const money = (n: number) => moneyText(n * 100, "USD", { digits: 3 });

// Compact duration: 45s · 1m 20s · 2h 5m.
export const fmtTime = (secs: number) => {
  const s = Math.round(secs);
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r ? `${m}m ${r}s` : `${m}m`;
  }
  // Whole minutes first, so 1h 59m 45s reads 2h, never 1h 60m.
  const tm = Math.round(s / 60);
  const h = Math.floor(tm / 60);
  const m = tm % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

// pre = setup, runs before sources are fetched · gather = sources fetched in
// parallel, time is the slowest step · post = analyze & write (vision,
// sorting, profile synthesis).
type Stage = "pre" | "gather" | "post";

type CostLine = {
  label: string;
  cost: number;
  secs: number;
  stage: Stage;
  active: boolean;
};

type CostParams = {
  // Models box.
  quality: SynthesisQuality; // profile text model
  // Images box — Collection (candidate pool per source) + Analysis (how many
  // of each pool the vision model reads; also what gets kept).
  gCollect: number; // Google collect (1–10) → Place Photo fetches
  igCollect: number; // Instagram collect (1–30) → Apify posts pulled
  gAnalyze: number; // Analyze Google (0–10, ≤ collect) → vision calls
  igAnalyze: number; // Analyze Instagram (0–30, ≤ collect) → vision calls
  // Links box — per-channel Firecrawl Search candidate counts (0 disables).
  links: LinkCounts;
  // 5 · Reviews — 0 skips the Apify Google Maps scrape.
  reviews?: number;
  // 4 · Social has no knobs; Create never runs it. Default on for a full enrich.
  social?: boolean;
  // 2 · Serp. Create never runs it.
  serp?: boolean;
  // 3 · Links scrapes the website it finds. Create never runs it.
  scrape?: boolean;
  // 7 · Description.
  synth?: boolean;
};

/** Reviews Enrich and Deep Update pull, always: no setting changes it. */
export const REVIEWS_FIXED = 100;

export type CostEstimate = {
  lines: CostLine[];
  active: CostLine[];
  perPlace: number;
  perPlaceSecs: number;
};

// Build the per-function rate rows and the aggregate cost/time for one
// enrichment. Every function runs on every full enrichment (no tiers). Rows
// scale with the live config knobs — Collection drives the Google-photo &
// IG-post volumes, Links drives how many channels are searched, and Analysis
// drives the vision calls (which zero out only when both analyze counts are 0).
//
// LABELS NAME THE SPEND, NOT A STEP: the step ladder is 0–8 (crenup-steps.ts)
// and the labels never carry a second numbering. Several steps own more than
// one line (6 · Images describes AND ranks; 7 · Description writes,
// categorises and persists), and one line serves two steps — the Place
// Details call, which 0 · Seed and 1 · Details share. That is a mapping, not
// a numbering: never renumber these to make them one-to-one.
export function computeEnrichmentCost({
  quality,
  gCollect,
  igCollect,
  gAnalyze,
  igAnalyze,
  links,
  reviews = REVIEWS_FIXED,
  social = true,
  serp = true,
  scrape = true,
  synth = true,
}: CostParams): CostEstimate {
  // One tier since MESITA-3966 (efficient, gpt-6-luna).
  const synthCost = COST_RATES.synthEfficient;
  const synthSecs = TIME_RATES.synthEfficient;
  const visionImgs = gAnalyze + igAnalyze;
  const visionActive = visionImgs > 0;
  const visionCostPer = COST_RATES.visionEfficient;
  const visionSecsPer = TIME_RATES.visionEfficient;
  const visionRounds = Math.ceil(visionImgs / VISION_CONCURRENCY);

  const googlePhotoCost = COST_RATES.googlePhoto * gCollect;
  const igApifyCost =
    COST_RATES.apifyInstagramProfile +
    COST_RATES.apifyInstagramPost * igCollect +
    COST_RATES.apifyInstagramVerify;
  const reviewsActive = reviews > 0;
  const igActive = social && igCollect > 0;
  const enabledChannels = LINK_CHANNELS.filter((c) => links[c] > 0).length;
  const discoverySearchCost = COST_RATES.firecrawlSearch * enabledChannels;
  const discoveryActive = enabledChannels > 0;

  // Each line: cost (USD) + secs (duration) + stage for the wall-clock model.
  // pre = serial before gather · gather = concurrent · post = serial after.
  const lines: CostLine[] = [
    {
      label: "Google profile",
      cost: COST_RATES.googleDetails,
      secs: TIME_RATES.googleBasics,
      stage: "pre",
      active: true,
    },
    {
      label: "Google photos",
      cost: googlePhotoCost,
      secs: 0,
      stage: "pre",
      active: true,
    },
    {
      label: "Timezone",
      cost: COST_RATES.googleTimezone,
      secs: 0,
      stage: "pre",
      active: true,
    },
    {
      label: "SERP summary",
      cost: COST_RATES.perplexityAgent,
      secs: TIME_RATES.discoveryAgent,
      stage: "gather",
      active: serp,
    },
    {
      label: "Link discovery",
      cost: discoverySearchCost,
      secs: TIME_RATES.discoverySearch,
      stage: "pre",
      active: discoveryActive,
    },
    {
      label: "Website scrape",
      cost: COST_RATES.firecrawlScrape,
      secs: 0,
      stage: "pre",
      active: scrape,
    },
    {
      label: "Agent validate + contacts",
      cost: COST_RATES.perplexityAgent,
      secs: TIME_RATES.discoveryAgent,
      stage: "pre",
      active: discoveryActive,
    },
    {
      // 5 · Reviews costs land HERE, between 3 · Links and 4 · Social, and
      // that is not a typo: the Apify Google Maps scrape fires into the background early and is
      // collected at the end, so it overlaps everything after it. The rows are
      // in SPEND order, which is wall-clock order — not queue order.
      label: "Google reviews + images",
      cost: apifyMapsUsd(reviews),
      secs: TIME_RATES.apifyGoogleMaps,
      stage: "gather",
      active: reviewsActive,
    },
    {
      label: "Instagram",
      cost: igApifyCost,
      secs: TIME_RATES.apifyInstagram,
      stage: "gather",
      active: igActive,
    },
    {
      label: "Facebook",
      cost: COST_RATES.apifyFacebook,
      secs: TIME_RATES.apifyFacebook,
      stage: "gather",
      active: social,
    },
    {
      label: "Image descriptions",
      cost: visionImgs * visionCostPer,
      // Parallel: the whole analyze pool is described at once, so time is the
      // number of rounds (≈1) × per-image, not N × per-image.
      secs: visionRounds * visionSecsPer,
      stage: "post",
      active: visionActive,
    },
    {
      label: "Image ranking",
      cost: COST_RATES.sort,
      secs: TIME_RATES.sort,
      stage: "post",
      active: visionActive,
    },
    {
      label: `Presentation synthesis — ${quality}`,
      cost: synthCost,
      secs: synthSecs,
      stage: "post",
      active: synth,
    },
    {
      label: "Category → tags",
      cost: COST_RATES.sort * 2,
      secs: TIME_RATES.sort * 2,
      stage: "post",
      active: synth,
    },
    {
      label: "Persist data + images",
      cost: 0,
      secs: 5,
      stage: "post",
      active: synth,
    },
  ];

  const active = lines.filter((l) => l.active);
  const perPlace = active.reduce((s, l) => s + l.cost, 0);
  // Wall-clock: serial pre + the SLOWEST concurrent gather + serial post.
  const preSecs = active.filter((l) => l.stage === "pre").reduce((s, l) => s + l.secs, 0);
  const gatherSecs = active
    .filter((l) => l.stage === "gather")
    .reduce((mx, l) => Math.max(mx, l.secs), 0);
  const postSecs = active.filter((l) => l.stage === "post").reduce((s, l) => s + l.secs, 0);
  const perPlaceSecs = preSecs + gatherSecs + postSecs;

  return { lines, active, perPlace, perPlaceSecs };
}

const ZERO_LINKS: LinkCounts = {
  website: 0,
  instagram: 0,
  facebook: 0,
  opentable: 0,
  ubereats: 0,
};

/** Live Crenup knobs → the cost model. Vision off zeroes analyze counts. */
function costParamsFromSettings(s: CrenupSettings): CostParams {
  const vision = s.imageVisionEnabled;
  return {
    quality: s.synthesisQuality,
    gCollect: s.gatherGoogleImages,
    igCollect: s.gatherInstagramDepth,
    gAnalyze: vision ? s.analyzeGoogleImages : 0,
    igAnalyze: vision ? s.analyzeInstagramImages : 0,
    links: {
      website: s.discoverWebsiteN,
      instagram: s.discoverInstagramN,
      facebook: s.discoverFacebookN,
      opentable: s.discoverOpentableN,
      ubereats: s.discoverUbereatsN,
    },
    // Fixed (MESITA-3939): Enrich and Deep Update pull the 100 newest
    // reviews, and Updation says "fixed".
    reviews: REVIEWS_FIXED,
    social: true,
    serp: true,
    scrape: true,
    synth: true,
  };
}

/**
 * One Create run: Pulse + Details + door Description (one batched prompt,
 * §8.4 v3 gate D1) + Embedding. Not functions 3–8. The door is skipped when
 * the create queues a full Enrich — this card estimates the door-running
 * case.
 */
export function computeCreateCost(s: CrenupSettings): CostEstimate {
  return computeEnrichmentCost({
    ...costParamsFromSettings(s),
    gCollect: 1,
    igCollect: 0,
    gAnalyze: 0,
    igAnalyze: 0,
    links: ZERO_LINKS,
    reviews: 0,
    social: false,
    serp: false,
    scrape: false,
    synth: true,
  });
}

/** One Enrich of one place: live knobs. */
export function computeEnrichTickCost(s: CrenupSettings): CostEstimate {
  return computeEnrichmentCost(costParamsFromSettings(s));
}

