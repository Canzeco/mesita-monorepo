// Published per-place USD, first paid tier, after Google's free cap (traced
// 2026-11-21). The Cost page renders these lines; when each variable job runs
// is not typed here but read from Updation's live schedule (ViewSchedule). The Create and Rebuild
// calculator imports the Apify units so it stops using a flat $0.30.
// A page load is not a line: it reads Postgres.

export type CostLine = {
  vendor: string;
  what: string;
  count: number;
  usd: number;
};

export type CostGroup = "fixed" | "variable";

export type CostJob = {
  id: "create" | "fast-update" | "deep-update" | "enrich";
  /** Which block of the Cost page. Not a config section key. */
  group: CostGroup;
  title: string;
  /** Second name for the same run. Not a second charge. */
  alsoCalled?: string;
  /** What the run is. Its cadence comes from the schedule, never this text. */
  when: string;
  note?: string;
  lines: CostLine[];
};

/** Apify Free, compass/crawler-google-places, per event. */
const MAPS_PLACE_USD = 0.004;
const MAPS_DETAILS_USD = 0.002;
const MAPS_REVIEW_USD = 0.0005;
/** Apify Free, facebook-pages-scraper, one page. The old Updation card used $0.01. */
export const FACEBOOK_PAGE_USD = 0.012;
/** Firecrawl, one /search call. The build runs one per discovery channel. */
export const FIRECRAWL_SEARCH_USD = 0.0076;
/** Firecrawl, one website scrape. */
export const FIRECRAWL_SCRAPE_USD = 0.0038;
/** Perplexity Agent, one Scout or Resolver call, fallback rate. */
export const PERPLEXITY_AGENT_USD = 0.02;

/** One Maps run that asks for reviews. Zero reviews means the run does not fire. */
export function apifyMapsUsd(reviews: number): number {
  if (reviews <= 0) return 0;
  return MAPS_PLACE_USD + MAPS_DETAILS_USD + reviews * MAPS_REVIEW_USD;
}

const FAST_LINES: CostLine[] = [
  { vendor: "Google", what: "Place Details, Enterprise + Atmosphere", count: 1, usd: 0.025 },
  { vendor: "Google", what: "Time Zone", count: 1, usd: 0.005 },
];

/** Foursquare Places API, first paid tier: a Pro call (the search) and a
 *  Premium call (details with popularity). The first 10,000 Pro calls a month
 *  are free. https://foursquare.com/pricing/ (read 2026-12-17). */
export const FOURSQUARE_PRO_USD = 0.015;
export const FOURSQUARE_PREMIUM_USD = 0.01875;
/** OpenAI text-embedding-3-small, US$0.02 per million tokens: one Semantic
 *  Summary is a few hundred tokens. */
const EMBEDDING_USD = 0.00001;

const DEEP_UPDATE_LINES: CostLine[] = [
  { vendor: "Google", what: "Place Details, Enterprise (rating and review count)", count: 1, usd: 0.02 },
  { vendor: "Apify", what: "Google Maps, place + details + 100 reviews", count: 1, usd: 0.056 },
  { vendor: "Apify", what: "Instagram profile", count: 1, usd: 0.0026 },
  { vendor: "Apify", what: "Facebook page", count: 1, usd: FACEBOOK_PAGE_USD },
  { vendor: "Foursquare", what: "Place details with popularity, Premium", count: 1, usd: FOURSQUARE_PREMIUM_USD },
];

const ENRICH_LINES: CostLine[] = [
  { vendor: "Google", what: "Place Details, Enterprise + Atmosphere", count: 1, usd: 0.025 },
  { vendor: "Google", what: "Time Zone", count: 1, usd: 0.005 },
  { vendor: "Google", what: "Place photos", count: 10, usd: 0.07 },
  { vendor: "Google", what: "Place Details, Enterprise (rating and review count)", count: 1, usd: 0.02 },
  { vendor: "Apify", what: "Google Maps, place + details + 100 reviews", count: 1, usd: 0.056 },
  { vendor: "Apify", what: "Instagram profile", count: 1, usd: 0.0026 },
  { vendor: "Apify", what: "Instagram posts", count: 10, usd: 0.027 },
  { vendor: "Apify", what: "Facebook page", count: 1, usd: FACEBOOK_PAGE_USD },
  { vendor: "Firecrawl", what: "Search, five channels", count: 5, usd: 5 * FIRECRAWL_SEARCH_USD },
  { vendor: "Firecrawl", what: "Website scrape", count: 1, usd: FIRECRAWL_SCRAPE_USD },
  { vendor: "Perplexity", what: "Agent, Scout and Resolver, fallback rate", count: 2, usd: 2 * PERPLEXITY_AGENT_USD },
  { vendor: "OpenAI", what: "Vision, ranking, synthesis", count: 1, usd: 0.0036 },
  { vendor: "OpenAI", what: "Embedding of the Semantic Summary", count: 1, usd: EMBEDDING_USD },
];

/** Create runs the whole pipeline (MESITA-6926): the build's lines, plus the
 *  door prompt that writes the quick basic profile first. */
const CREATE_LINES: CostLine[] = [
  ...ENRICH_LINES,
  { vendor: "OpenAI", what: "Door prompt, gpt-6-luna", count: 1, usd: 0.002 },
  { vendor: "Foursquare", what: "Place search, Pro", count: 1, usd: FOURSQUARE_PRO_USD },
  { vendor: "Foursquare", what: "Place details with popularity, Premium", count: 1, usd: FOURSQUARE_PREMIUM_USD },
];

export const COST_JOBS: CostJob[] = [
  {
    id: "create",
    group: "fixed",
    title: "Create",
    when: "Once per new Google place. It runs the whole pipeline: a basic profile first, then the full build.",
    note: "Foursquare gives the first 10,000 Pro calls a month free, so the search line is US$0 until then.",
    lines: CREATE_LINES,
  },
  {
    id: "fast-update",
    group: "variable",
    title: "Fast Update",
    when: "Place details and time zone.",
    note: "US$0.025 of this is Place Details Enterprise + Atmosphere. The call asks for reviews and atmosphere fields, then drops them. The fields it keeps are the US$0.020 Enterprise price.",
    lines: FAST_LINES,
  },
  {
    id: "deep-update",
    group: "variable",
    title: "Deep Update",
    when: "Reviews and follower counts. This is not Rebuild.",
    note: "About US$0.095 when the place has neither Instagram nor Facebook. Visiting hours ride on the same Google Maps run at no extra charge; a place Google has no histogram for gets one small Enricher-model call instead.",
    lines: DEEP_UPDATE_LINES,
  },
  {
    id: "enrich",
    group: "variable",
    title: "Rebuild",
    when: "The whole build again, on places with no owner: website, Instagram, Facebook, and 100 reviews.",
    note: "About US$0.262 with no Instagram and no Facebook. Create runs these same calls once.",
    lines: ENRICH_LINES,
  },
];

/** Round to the tenth of a cent the page prints. */
export function jobTotal(job: CostJob): number {
  const sum = job.lines.reduce((s, line) => s + line.usd, 0);
  return Math.round(sum * 1000) / 1000;
}

export function jobsIn(group: CostGroup): CostJob[] {
  return COST_JOBS.filter((job) => job.group === group);
}

/** Updation's schedule for each level (enrichment_config): "first after N,
 *  then every M" for both Updates, only "every M" for Rebuild. */
export type ViewSchedule = {
  fastEnabled: boolean;
  fastFirst: number;
  fastEvery: number;
  deepEnabled: boolean;
  deepFirst: number;
  deepEvery: number;
  /** Rebuild has no switch and no first-after (MESITA-6926): views M, 2M…;
   *  0 = never on views. */
  enrichEvery: number;
};

/** The code defaults, the ones Updation shows when its read fails. */
export const DEFAULT_SCHEDULE: ViewSchedule = {
  fastEnabled: true,
  fastFirst: 10,
  fastEvery: 10,
  deepEnabled: true,
  deepFirst: 50,
  deepEvery: 50,
  enrichEvery: 300,
};

/** Due at first, first+every, first+2·every…; every 0 = once (place-requests.ts viewCycleDue). */
function cycleDue(count: number, first: number, every: number): boolean {
  if (first < 0 || count < first) return false;
  if (count === first) return true;
  return every >= 1 && (count - first) % every === 0;
}

/**
 * How many times each variable job runs for a place over its first `views`
 * unique viewers, by the server's rules: count 0 is the create (a level whose
 * first-after is 0 runs there, updation-at-create.ts). Create already ran the
 * build, so Rebuild runs at views every, 2·every…, and a view that starts a
 * Rebuild runs neither Update. Assumes every run succeeds and no owner.
 */
function runsInFirstViews(
  schedule: ViewSchedule,
  views = 300,
): { fast: number; deepUpdate: number; enrich: number } {
  const runs = { fast: 0, deepUpdate: 0, enrich: 0 };
  for (let count = 0; count <= views; count++) {
    const rebuildNow =
      count > 0 && schedule.enrichEvery >= 1 && count % schedule.enrichEvery === 0;
    if (rebuildNow) {
      runs.enrich++;
      continue;
    }
    if (schedule.fastEnabled && cycleDue(count, schedule.fastFirst, schedule.fastEvery)) runs.fast++;
    if (schedule.deepEnabled && cycleDue(count, schedule.deepFirst, schedule.deepEvery)) runs.deepUpdate++;
  }
  return runs;
}

/**
 * The variable side over the first 300 unique viewers, on the given schedule.
 * On the defaults view 300 starts the first Rebuild and skips the updates on
 * that view, so Fast Update fires 29 times, not 30, and Deep Update 5, not 6.
 */
export function first300Viewers(schedule: ViewSchedule = DEFAULT_SCHEDULE): {
  fast: number;
  deepUpdate: number;
  enrich: number;
  runs: { fast: number; deepUpdate: number; enrich: number };
} {
  const runs = runsInFirstViews(schedule, 300);
  const cost = (id: CostJob["id"], n: number) =>
    Math.round(jobTotal(COST_JOBS.find((j) => j.id === id)!) * n * 1000) / 1000;
  return {
    fast: cost("fast-update", runs.fast),
    deepUpdate: cost("deep-update", runs.deepUpdate),
    enrich: cost("enrich", runs.enrich),
    runs,
  };
}
