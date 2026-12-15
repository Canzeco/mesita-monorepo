import {
  describeFromFacts,
  fetchGooglePhotoUrls,
  fetchGooglePlace,
  capPresentation,
  fetchTimezone,
  profileFromGoogle,
  type GooglePlace,
} from "./google-spine.ts";
import {
  defaultImageKnobs,
  fetchInstagramPosts,
  rankGallery,
  rankPostsByLikes,
  type ImageKnobs,
  type PhotoAnalysis,
} from "./images.ts";
import { discoverLinks } from "./links.ts";
import { LINK_FIELDS, linkCounts, type LinkField } from "./links-fields.ts";
import { closesAtFromPeriods } from "./hours.ts";
import { fetchDraftSync } from "./draft-sync.ts";
import { scoutPlace } from "./scout.ts";
import type { RanSteps } from "./steps.ts";
import { CostLedger, inStep } from "./cost.ts";

// Paid vendor calls must not be replayed by the platform.
export const NO_RETRY = { maxRetries: 0, waitDurationMs: 1000, backoffScaling: 1 };
// One place is minutes of work, every fetch in it has its own deadline
// (timeout.ts). A task that outlives these is stuck, so the platform ends it
// and the stop turns the place back. 30 minutes holds the slowest place: two
// deep-research calls (5 min each), Sync, Images and a 7-minute write wait
// (MESITA-6260). 50 places at two a time, at their usual few minutes, stay
// under the 6 hours after which the hourly sweep frees a place on its own.
export const PLACE_TIMEOUT_SECONDS = 30 * 60;
export const PLACES_TIMEOUT_SECONDS = 5 * 3600;
// Two places at a time. Each one calls Google, Perplexity, Firecrawl, Apify
// and OpenAI, and Firecrawl Search allows 10 a minute.
export const AT_ONCE = 2;

/** The Enrichment page's knobs as the job carries them. A missing one takes
 *  the code default. */
export type EnrichmentKnobs = {
  discoverWebsiteN?: number;
  discoverInstagramN?: number;
  discoverFacebookN?: number;
  discoverOpentableN?: number;
  discoverUbereatsN?: number;
  perplexityPreset?: string;
  scoutInstructions?: string;
  resolverInstructions?: string;
  gatherGoogleImages?: number;
  gatherInstagramDepth?: number;
  analyzeGoogleImages?: number;
  analyzeInstagramImages?: number;
  saveTotalImages?: number;
  visionEnabled?: boolean;
  saveImagesToStorage?: boolean;
  imageAnalysisPrompt?: string;
  imageSortingPrompt?: string;
  visionModel?: string;
  sortModel?: string;
};

// There is one Enrich (MESITA-2799): every job runs the whole ladder and
// replaces what it finds. A job from an older caller may still carry `depth`
// or `overwrite`; neither is read.

/** What the start Edge Function sends for one place. */
export type EnrichJob = {
  placeId: string;
  googlePlaceId: string;
  knobs?: EnrichmentKnobs;
  /** Profile at the moment enriching was marked. The write refuses a newer row. */
  baseUpdatedAt?: string | null;
  /** What queued the run (an enrich-triggers run trigger); the write records it. */
  trigger?: string;
  /** The Scout's message for this place, built by the Edge Function. A job
   *  without one skips step 2. */
  scoutInput?: string;
  /** The links the place holds now. Sync and Images read them when the run finds none. */
  savedInstagramUrl?: string | null;
  savedFacebookUrl?: string | null;
};

/** A finished place, ready for the one write. */
export type BuiltEnrichment = {
  closed?: false;
  patch: Record<string, unknown>;
  mirrorPhotos: boolean;
  photoAnalyses: PhotoAnalysis[];
  /** Steps whose outcome only the task saw (the Scout and Links). */
  steps: RanSteps;
  /** The Scout's read: the write's Presentation grounds on it. Never a column. */
  serpSummary: string | null;
  /** Each step's time and what this run produced, for the one steps log line. */
  ran?: StepRun[];
};

/** One timed step: how long it took and what it produced, for the steps log line. */
export type StepRun = { step: string; ms: number; produced: string };

/** A listing Google calls permanently closed. The run stops at Details. */
export type ClosedListing = { closed: true };

/** Liveness, step 1's subprocess: read off the same Place Details response. */
export function isPermanentlyClosed(details: { businessStatus?: string }): boolean {
  return details.businessStatus?.trim().toUpperCase() === "CLOSED_PERMANENTLY";
}

/**
 * Runs one place's ladder up to the write: Details, the Scout, Links, Sync,
 * Images and a working description.
 *
 * A finished place is the Google spine, the Scout's read of the web, the
 * official links Firecrawl sourced and the Resolver kept, the gallery the
 * Enrichment page asked for, the 100 newest Google reviews from Apify (Places
 * itself returns only five), and a description: Google's own summary when it
 * has one, otherwise one written from those facts. The description is never a
 * column, it gates the run: the stored Presentation is the write's, which
 * synthesizes it and falls back to Google's summary (pitch/story, capped at
 * PRESENTATION_MAX). A listing Google calls permanently closed stops right
 * after Details, before any paid step. Anything else short of a finished
 * profile throws before the write.
 *
 * Each timed step's vendor calls charge `ledger` (MESITA-2806). The caller
 * owns it, so a run that throws still reports what it spent.
 */
export async function buildEnrichment(
  job: EnrichJob,
  ledger: CostLedger = new CostLedger(),
): Promise<BuiltEnrichment | ClosedListing> {
  const googlePlaceId = job.googlePlaceId?.trim() ?? "";
  if (!job.placeId?.trim() || !googlePlaceId) {
    throw new Error("Enrichment needs a place id and a Google place id.");
  }
  const googleKey = process.env.GMP_KEY?.trim() ?? "";
  if (!googleKey) throw new Error("Render is missing GMP_KEY");

  const ran: StepRun[] = [];
  const timed = async <T>(step: string, work: () => Promise<T>, produced: (value: T) => string): Promise<T> => {
    const started = Date.now();
    const value = await inStep(ledger, step, work);
    ran.push({ step, ms: Date.now() - started, produced: produced(value) });
    return value;
  };
  const details = await timed("details", () => fetchGooglePlace(googlePlaceId, googleKey), (d) =>
    isPermanentlyClosed(d) ? "closed" : "ok");
  if (isPermanentlyClosed(details)) return { closed: true };
  const spine = profileFromGoogle(details, googlePlaceId);
  if (!spine.ok) throw new Error(spine.error);
  await addTimezone(spine.patch, details, googleKey);
  const name = typeof spine.patch.google_name === "string" ? spine.patch.google_name : "";
  const city = addressPart(details, ["locality", "administrative_area_level_2"])?.longText?.trim() || null;
  const knobs = job.knobs ?? {};
  const scout = job.scoutInput?.trim()
    ? await timed("serp", () => scoutPlace({
      input: job.scoutInput!,
      instructions: knobs.scoutInstructions,
      preset: knobs.perplexityPreset,
      perplexityKey: process.env.PERPLEXITY_KEY,
    }), (read) => read?.identity || read?.summary ? "read" : "none")
    : null;
  const discovered = await timed("links", () => discoverLinks({
    name,
    city,
    country: addressPart(details, ["country"])?.shortText?.trim() || null,
    category: details.primaryType ?? null,
    google: Object.fromEntries(LINK_FIELDS.map((field) => [field, stringField(spine.patch[field])])),
    // Every counted link is looked for again; one the Resolver keeps replaces the saved one.
    counts: linkCountsFromKnobs(knobs),
    preset: knobs.perplexityPreset,
    instructions: knobs.resolverInstructions,
    // The identity note is the Resolver's; a Scout that wrote only a summary
    // (an older prompt on the job) still gives it that.
    context: scout?.identity ?? scout?.summary ?? null,
    firecrawlKey: process.env.FIRECRAWL_KEY,
    perplexityKey: process.env.PERPLEXITY_KEY,
  }), (found) => Object.keys(found.links).join("+") || "none");
  const links = discovered.links;
  Object.assign(spine.patch, links);
  const accounts = accountsAfterRun(spine.patch, job);
  Object.assign(spine.patch, await timed("social+reviews", () => fetchDraftSync({
    googlePlaceId,
    ...accounts,
  }), (sync) => {
    const reviews = sync.google_reviews;
    return `${Array.isArray(reviews) ? reviews.length : 0}reviews`;
  }));

  const openaiKey = process.env.OPENAI_KEY?.trim() ?? "";
  const images = imageKnobs(knobs);
  const photos = await timed("images", async () => {
    const posts = await fetchInstagramPosts({
      instagramUrl: accounts.instagramUrl,
      depth: knobs.gatherInstagramDepth ?? 10,
      apifyKey: process.env.APIFY_KEY,
    });
    return rankGallery({
      google: await fetchGooglePhotoUrls(details.photos, googleKey, images.gatherGoogleImages),
      instagram: rankPostsByLikes(posts),
      knobs: images,
      openaiKey,
    });
  }, (gallery) => `${gallery.urls.length}photos`);
  if (photos.urls.length > 0) spine.patch.photos = photos.urls;

  let description = spine.description;
  let generated = false;
  if (!description) {
    if (!openaiKey) throw new Error("Google has no summary and Render is missing OPENAI_KEY");
    description = await timed("description", () => describeFromFacts(factsWithLinks(spine.facts, links), openaiKey),
      (text) => text ? "generated" : "none");
    generated = true;
  } else {
    ran.push({ step: "description", ms: 0, produced: "google" });
  }
  if (!description) throw new Error("The place has no description, so it was not written.");

  const patch: Record<string, unknown> = commitPatch({
    ...spine.patch,
    content_state: "ready",
    enriched_at: new Date().toISOString(),
    // Paid for, so sent: the write falls back to it as the Presentation when
    // its own synthesis gives none. Google's summary already rides as pitch/story.
    ...(generated ? { story: capPresentation(description) } : {}),
  });
  // The summary vector is the write function's: it embeds the profile as it
  // is stored, last, which Render does not know yet (MESITA-6149).
  const steps: RanSteps = { links: discovered.report };
  if (scout) steps.serp = scout.report;
  return {
    patch,
    mirrorPhotos: knobs.saveImagesToStorage !== false,
    photoAnalyses: photos.analyses,
    steps,
    serpSummary: scout?.summary ?? null,
    ran,
  };
}

/** The place's IANA zone and, read in it, today's closing time. No coordinates
 *  or no zone: neither is set. */
async function addTimezone(patch: Record<string, unknown>, details: GooglePlace, googleKey: string): Promise<void> {
  const { lat, lng } = patch;
  if (typeof lat !== "number" || typeof lng !== "number") return;
  const timezone = await fetchTimezone(lat, lng, googleKey);
  if (!timezone) return;
  patch.timezone = timezone;
  const closesAt = closesAtFromPeriods(details.regularOpeningHours?.periods, timezone);
  if (closesAt) patch.closes_at = closesAt;
}

/** How many candidates each link field's search asks for, from the knobs. */
function linkCountsFromKnobs(knobs: EnrichmentKnobs): Record<LinkField, number> {
  return linkCounts({
    website_url: knobs.discoverWebsiteN,
    instagram_url: knobs.discoverInstagramN,
    facebook_url: knobs.discoverFacebookN,
    opentable_url: knobs.discoverOpentableN,
    uber_eats_url: knobs.discoverUbereatsN,
  });
}

/** The Enrichment page's image knobs over the code defaults. Analyze Google
 *  defaults to Gather Google. */
function imageKnobs(knobs: EnrichmentKnobs): ImageKnobs {
  const base = defaultImageKnobs();
  const gatherGoogleImages = countOr(knobs.gatherGoogleImages, base.gatherGoogleImages);
  return {
    ...base,
    gatherGoogleImages,
    analyzeGoogleImages: countOr(knobs.analyzeGoogleImages, gatherGoogleImages),
    analyzeInstagramImages: countOr(knobs.analyzeInstagramImages, base.analyzeInstagramImages),
    saveTotalImages: countOr(knobs.saveTotalImages, base.saveTotalImages),
    visionEnabled: knobs.visionEnabled !== false,
    imageAnalysisPrompt: knobs.imageAnalysisPrompt?.trim() || base.imageAnalysisPrompt,
    imageSortingPrompt: knobs.imageSortingPrompt?.trim() || base.imageSortingPrompt,
    visionModel: knobs.visionModel?.trim() || base.visionModel,
    sortModel: knobs.sortModel?.trim() || base.sortModel,
  };
}

function countOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** The first address component of one of `types`, tried in order, the order
 *  _shared/enrich/enrich-google-basics.ts reads them. */
function addressPart(details: GooglePlace, types: string[]) {
  for (const type of types) {
    const part = details.addressComponents?.find((row) => row.types?.includes(type));
    if (part) return part;
  }
  return null;
}

function stringField(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** The accounts the place ends this run with: what the run writes, else the
 *  saved link, which stays. Sync and Images read these (MESITA-3251); the commit
 *  writes only what the run found, so a saved link is not rewritten. */
export function accountsAfterRun(
  patch: Record<string, unknown>,
  job: Pick<EnrichJob, "savedInstagramUrl" | "savedFacebookUrl">,
): { instagramUrl: string | null; facebookUrl: string | null } {
  return {
    instagramUrl: stringField(patch.instagram_url) ?? stringField(job.savedInstagramUrl),
    facebookUrl: stringField(patch.facebook_url) ?? stringField(job.savedFacebookUrl),
  };
}

function factsWithLinks(facts: string, links: Partial<Record<LinkField, string>>): string {
  const lines = Object.entries(links).map(([key, url]) => `${key}: ${url}`);
  return lines.length ? `${facts}\n${lines.join("\n")}` : facts;
}

/** Columns the write EF infers (MESITA-2790); Render's patch never carries them. */
const MESITA_OWNED = ["category", "category_label", "tags"] as const;

/** What the run commits. A fresh value replaces the saved one; an empty one
 *  (null, blank, an empty list) is dropped, so a step that found nothing or
 *  failed never blanks a filled column (MESITA-2799). */
export function commitPatch(patch: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    if ((MESITA_OWNED as readonly string[]).includes(key)) continue;
    if (value == null) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    if (Array.isArray(value) && value.length === 0) continue;
    next[key] = value;
  }
  return next;
}
