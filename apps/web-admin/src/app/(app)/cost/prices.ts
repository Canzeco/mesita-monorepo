// Published per-place USD, first paid tier, after Google's free cap (traced
// 2026-11-21). The Cost page renders these lines; when each variable job runs
// is not typed here but read from Updation's live schedule (ViewSchedule). Updation's Create and Enrich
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
export const MAPS_PLACE_USD = 0.004;
export const MAPS_DETAILS_USD = 0.002;
export const MAPS_REVIEW_USD = 0.0005;
/** Apify Free, facebook-pages-scraper, one page. The old Updation card used $0.01. */
export const FACEBOOK_PAGE_USD = 0.012;
/** Firecrawl, one /search call. Enrich runs one per discovery channel. */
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

const CREATE_LINES: CostLine[] = [
  { vendor: "Google", what: "Place Details, Enterprise + Atmosphere", count: 1, usd: 0.025 },
  { vendor: "Google", what: "Time Zone", count: 1, usd: 0.005 },
  { vendor: "Google", what: "Place photo", count: 1, usd: 0.007 },
  { vendor: "OpenAI", what: "Door prompt, gpt-6-luna", count: 1, usd: 0.002 },
];

const FAST_LINES: CostLine[] = [
  { vendor: "Google", what: "Place Details, Enterprise + Atmosphere", count: 1, usd: 0.025 },
  { vendor: "Google", what: "Time Zone", count: 1, usd: 0.005 },
];

const DEEP_UPDATE_LINES: CostLine[] = [
  { vendor: "Google", what: "Place Details, Enterprise (rating and review count)", count: 1, usd: 0.02 },
  { vendor: "Apify", what: "Google Maps, place + details + 100 reviews", count: 1, usd: 0.056 },
  { vendor: "Apify", what: "Instagram profile", count: 1, usd: 0.0026 },
  { vendor: "Apify", what: "Facebook page", count: 1, usd: FACEBOOK_PAGE_USD },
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
];

export const COST_JOBS: CostJob[] = [
  {
    id: "create",
    group: "fixed",
    title: "Create",
    when: "Once per new Google place. It does not start Enrich.",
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
    when: "Reviews and follower counts. This is not Enrich.",
    note: "About US$0.076 when the place has neither Instagram nor Facebook.",
    lines: DEEP_UPDATE_LINES,
  },
  {
    id: "enrich",
    group: "variable",
    title: "Enrich",
    alsoCalled: "Deep Enrich",
    when: "Website, Instagram, Facebook, and 100 reviews.",
    note: "About US$0.262 with no Instagram and no Facebook. Deep Enrich is this same run.",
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

/** Updation's "first after N, then every M" for each level (enrichment_config). */
export type ViewSchedule = {
  fastEnabled: boolean;
  fastFirst: number;
  fastEvery: number;
  deepEnabled: boolean;
  deepFirst: number;
  deepEvery: number;
  /** Deep Enrich has no switch; its first-after is the request threshold. */
  enrichFirst: number;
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
  enrichFirst: 10,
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
 * first-after is 0 runs there, updation-at-create.ts), the first Enrich runs
 * at the threshold and again at threshold + k·every, and a view that starts
 * Enrich runs neither Update. Assumes every run succeeds and no owner.
 */
export function runsInFirstViews(
  schedule: ViewSchedule,
  views = 300,
): { fast: number; deepUpdate: number; enrich: number } {
  const runs = { fast: 0, deepUpdate: 0, enrich: 0 };
  let enriched = false;
  for (let count = 0; count <= views; count++) {
    const enrichNow = count === 0
      ? schedule.enrichFirst === 0
      : enriched
      ? schedule.enrichEvery >= 1 && count > schedule.enrichFirst &&
        cycleDue(count, schedule.enrichFirst, schedule.enrichEvery)
      : count >= Math.max(1, schedule.enrichFirst);
    if (enrichNow) {
      runs.enrich++;
      enriched = true;
      continue;
    }
    if (schedule.fastEnabled && cycleDue(count, schedule.fastFirst, schedule.fastEvery)) runs.fast++;
    if (schedule.deepEnabled && cycleDue(count, schedule.deepFirst, schedule.deepEvery)) runs.deepUpdate++;
  }
  return runs;
}

/**
 * The variable side over the first 300 unique viewers, on the given schedule.
 * On the defaults view 10 starts the first Enrich and skips the updates on
 * that view, so Fast Update fires 29 times, not 30.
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
