// Shared create-place core — THE CREATE RUN (docs/enrichment/ladder.md, MESITA-2027): one
// run, synchronous, the front door.
//
// ONE LADDER, AND CREATE RUNS A SUBSET OF IT: 0, 1, 7, 8. The numbers belong
// to the ladder (crenup-ladder.ts), so "which step is this" has one answer; a
// caller simply runs fewer.
//
//   0 seed        → dedupe on google_place_id, mint the paired rows
//                   (content_state ready, enriched_at null).
//                   NEVER STAMPED: the row existing IS the seed.
//   1 details     → the Google spine persisted (fetchGoogleBasics fields,
//                   Google's own types in google_source_types, from which
//                   the taxonomy trigger derives the Google categories —
//                   no model, MESITA-2836; the families are step 7's,
//                   MESITA-2891)
//                   PLUS the first Google photo mirrored into
//                   place-images so a Created place can show a thumb. The
//                   LIVENESS GATE is a subprocess of this step, not a rung of
//                   its own: a place reported CLOSED_PERMANENTLY is REFUSED at
//                   the door, before any row exists.
//   7 description → the DOOR Description (gate D1): ONE batched prompt over
//                   the thin Google signals infers Mesita Tags, Presentation,
//                   Reservations and the Semantic Summary. The name is
//                   Google's (MESITA-6669): nothing infers one.
//                   A later Enrich run's step 7 redoes it with rich grounding.
//   8 embedding   → embed-only: the Summary vector of what the
//                   door wrote, awaited in this same function.
//
// Details, Description and Embedding are SHARED with the ENRICH queue — create
// AWAITS its subfunctions; enrich runs each as its own tick. Create STAMPS
// what it ran so a fresh place reads its true rungs immediately and state
// accumulates across create and every later run under one rule.
//
// CREATE RUNS THE WHOLE PIPELINE (MESITA-6926). The place is saved as
// `building` (hidden from every guest read), the quick door profile is written
// as the fallback, then startEnrichment (trigger on_create) hands it to
// Render. Every way that build ends publishes the place (publishBuiltPlace):
// the commit, a failed or refused commit, Render's stop, a refused start, the
// hourly sweep. If the start itself fails, Create publishes the quick profile
// at once. The reply says `enrichment.building` while the build runs.
//
// Callers: admin-place-create, consumer-place-create and business-place-create
// (and the paid add's place-create-store.ts). All create IMMEDIATELY
// (MESITA-127/128 dropped the staggered queue); only auth and response
// shaping differ per EF.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fetchGoogleBasics } from "../enrich/enrich-google-basics.ts";
import { deferFoursquare, foursquareServiceKey, syncFoursquare } from "../enrich/foursquare-places.ts";
import { storeFirstPlaceImage } from "./store-place-images.ts";
import { savePlaceData } from "./save-place.ts";
import { writeDoorProfile } from "./create-door-profile.ts";
import { reportCrenupSteps, stepDone } from "../enrich/crenup-report.ts";
import { evaluatePlaceForMap } from "../discovery/map-engine.ts";
import { omitReviewsTileColumns } from "./reviews-state.ts";
import { googleTypesPrimaryFirst } from "../integrations/google/google-table-b.ts";
import { googlePlacesKeyOrNull } from "../integrations/google/google-places.ts";
import { humanizeCategorySlug } from "../core/parse-utils.ts";
import { mainGoogleCategoryOnMesita } from "./categories.ts";
import { loadEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { anyAtCreate, runUpdationAtCreate, updationAtCreate } from "./updation-at-create.ts";
import { startEnrichment } from "../enrich/enrich-start.ts";
import { publishBuiltPlace } from "../enrich/publish.ts";
import { buildVisitingHours } from "../discovery/visiting-hours-build.ts";
import { runInBackground } from "../core/background.ts";
import { googleMetricsFromDetails, reviewSourcePatch } from "../enrich/review-sources.ts";
import { findPlaceByGooglePlaceId, type HeldPlace, placeHeldUnderOldId } from "./google-ids.ts";
import { BUILDING_STATE, isPlaceOpenable } from "./place-state.ts";
/** The Google numbers a create stores: the same patch a Reviews reload
 *  writes (`google_found` + stars + count), built from the Details response
 *  already in hand. Found is true because Details answered; a listing with
 *  no rating stores nulls under a true flag, as the verifier does
 *  (MESITA-2306). */
export function googleReviewsAtCreate(
  basics: { google_stars_overall?: unknown; google_review_count?: unknown },
): Record<string, unknown> {
  return reviewSourcePatch({
    source: "google",
    result: {
      found: true,
      metrics: googleMetricsFromDetails({
        rating: basics.google_stars_overall,
        userRatingCount: basics.google_review_count,
      }),
    },
  });
}

export type CreatedPlace = HeldPlace;

// The `enrichment` block every create response carries. `building` is true
// while the place's first build runs (MESITA-6926): the place answers state
// `building` and opens once it is `active`. False when the build could not
// start, so Create published the door profile at once.
type EnrichmentSummary = {
  photoCount: number;
  building: boolean;
};

export type CreatePlaceOutcome =
  | { ok: true; place: CreatedPlace; enrichment: EnrichmentSummary }
  | { ok: false; status: number; body: Record<string, unknown> };

/**
 * Get-or-create at a consumer door (MESITA-2298): opening a Google-only
 * result's profile creates the Mesita Place once, and every later open of
 * the same google_place_id resolves to that row. This is the "already
 * there" half: the response a consumer EF sends instead of the shared
 * core's 409, so the client opens the profile either way.
 */
export function openedExistingPlace(
  existing: CreatedPlace,
): {
  ok: true;
  created: false;
  place: CreatedPlace;
  enrichment: EnrichmentSummary;
} {
  return {
    ok: true,
    created: false,
    place: existing,
    enrichment: {
      photoCount: 0,
      building: existing.state === BUILDING_STATE,
    },
  };
}

/** MESITA-6182: a place Mesita holds but does not list (paused, archived) is
 *  not opened or answered as "existing": the guest cannot reach it, so the
 *  door says so with its own code. */
export const PLACE_NOT_LISTED_CODE = "place_not_listed";

export function placeNotListedBody(existing: CreatedPlace): Record<string, unknown> {
  return {
    ok: false,
    code: PLACE_NOT_LISTED_CODE,
    error: "This place isn't available on Mesita right now.",
    existing,
  };
}

/** The shared core's duplicate verdict, with the row it found. */
export function existingFromDuplicate(
  outcome: CreatePlaceOutcome,
): CreatedPlace | null {
  if (outcome.ok) return null;
  const body = outcome.body;
  if (body.code !== "place_already_exists") return null;
  const row = body.existing as Partial<CreatedPlace> | null | undefined;
  if (!row || typeof row.id !== "string") return null;
  return {
    id: row.id,
    slug: typeof row.slug === "string" ? row.slug : "",
    name: typeof row.name === "string" ? row.name : "",
    state: typeof row.state === "string" ? row.state : "active",
  };
}

/** What Google answered for a place that may be created. */
type Admitted = {
  ok: true;
  google: Extract<Awaited<ReturnType<typeof fetchGoogleBasics>>, { ok: true }>;
  /** Google's own types, primary first. */
  googleTypes: string[];
  /** Creation › "Allow places outside the allowed Google categories". */
  anyType: boolean;
  creation: Awaited<ReturnType<typeof loadEnrichmentConfig>>;
};
type Refusal = Extract<CreatePlaceOutcome, { ok: false }>;

/** A place Mesita already holds: opened by the door, or not listed. */
function held(existing: CreatedPlace): Refusal {
  return isPlaceOpenable(existing.state)
    ? {
      ok: false,
      status: 409,
      body: {
        ok: false,
        code: "place_already_exists",
        error: "This place is already on Mesita.",
        existing,
      },
    }
    : { ok: false, status: 409, body: placeNotListedBody(existing) };
}

/** Every gate before a row exists, cheapest first: already on Mesita, found on
 *  Google, still open, an allowed type. */
async function admitPlace(admin: SupabaseClient, googlePlaceId: string): Promise<Admitted | Refusal> {
  // decision: Pato (MESITA-468) — every create path requires a Google Place ID;
  // callers already validate, but guard here so a future caller can't skip it.
  if (!googlePlaceId.trim()) {
    return {
      ok: false,
      status: 400,
      body: { ok: false, error: "googlePlaceId is required" },
    };
  }

  // ── Early dedupe (idempotency on google_place_id): reject already-onboarded
  // places BEFORE spending any budget. savePlaceData dedupes again as a race
  // guard; gating here keeps a duplicate click cheap. ──
  const existing = await findPlaceByGooglePlaceId(admin, googlePlaceId);
  if (existing) return held(existing);

  // ── 1) Minimal seed — Google basics only. fetchGoogleBasics builds the
  // identity spine directly (no EF hop). No Apify/Firecrawl/Perplexity here —
  // deep enrichment is async. ──
  const GOOGLE_KEY = googlePlacesKeyOrNull();
  if (!GOOGLE_KEY) {
    return {
      ok: false,
      status: 500,
      body: { ok: false, error: "Server misconfigured (missing core secrets)" },
    };
  }
  const basicsRes = await fetchGoogleBasics(googlePlaceId, GOOGLE_KEY, {
    maxPhotos: 1,
  });
  if (!basicsRes.ok) {
    return {
      ok: false,
      status: basicsRes.status || 502,
      body: { ok: false, code: basicsRes.code, error: basicsRes.error },
    };
  }

  // ── The same place under another ID (MESITA-7107): Google may answer a
  // newer ID than the one asked, or this listing may be a place Mesita holds
  // whose ID Google changed. Either way it is already on Mesita. ──
  const basics = basicsRes.basics;
  const known = basics.google_place_id !== googlePlaceId
    ? await findPlaceByGooglePlaceId(admin, basics.google_place_id)
    : null;
  const renamed = known ?? await placeHeldUnderOldId(admin, {
    id: basics.google_place_id,
    name: basics.google_name,
    lat: basics.lat,
    lng: basics.lng,
    address: basics.address,
    phone: basics.phone,
  }, GOOGLE_KEY);
  if (renamed === "unknown") {
    return { ok: false, status: 503, body: { ok: false, code: "google_unreachable", error: "Couldn't check that place right now. Try again." } };
  }
  if (renamed) return held(renamed);

  // ── CREATE step 1 — DETAILS' LIVENESS subprocess. Still active? ────────
  // The same gate ENRICH runs at function 1, at the only moment it is cheaper
  // still: before a single row is minted. CLOSED_PERMANENTLY refuses the
  // create outright — a dead listing must not enter the catalog at all.
  // CLOSED_TEMPORARILY passes (a refurb is a real business) and a silent
  // Google passes (absence is a result). No stamp here on refusal: there is
  // no place to stamp against, which is the point.
  if (basicsRes.businessStatus === "CLOSED_PERMANENTLY") {
    return {
      ok: false,
      status: 422,
      body: {
        ok: false,
        code: "place_permanently_closed",
        error:
          "Google reports this place as permanently closed, so it can't be added to Mesita.",
      },
    };
  }
  // ── The type gate, the same as Search's. After Google, before persist. One ID, one 422
  // — a batch of creates never aborts as a unit. No minimum stars, reviews or
  // Popularity (MESITA-7415).
  // Creation › "Allow places outside the allowed Google categories" (MESITA-4681,
  // every app, off by default; a failed read is off): on, both type gates
  // below are skipped and the place lands on `undefined` when none of its
  // Google types is allowed.
  const creation = await loadEnrichmentConfig(admin);
  const anyType = creation.enrichAllowAnyGoogleCategory;
  const verdict = evaluatePlaceForMap(basicsRes.primaryType, { anyType });
  if (!verdict.eligible) {
    return {
      ok: false,
      status: 422,
      body: { ok: false, code: verdict.code, error: verdict.reason },
    };
  }

  // Google's own types, primary first, are google_source_types; the taxonomy
  // trigger derives the Google categories (google_types, all of them kept to
  // the catalog) and the shown category from them (MESITA-2836).
  const googleTypes = googleTypesPrimaryFirst(basicsRes.primaryType, basicsRes.googleTypes);

  // ── category gate (MESITA-2962): the main Google category must be allowed on
  // Mesita (a catalog_membership row). The Map gate reads the code map;
  // this reads the allow-list Categories shows, so a category with no row can
  // never be minted. Before persist, like the Map gate.
  const main = anyType
    ? { slug: null, enabled: true }
    : await mainGoogleCategoryOnMesita(admin, googleTypes);
  if (!main.enabled) {
    return {
      ok: false,
      status: 422,
      body: {
        ok: false,
        code: "category_not_on_mesita",
        error: "This kind of place isn't on Mesita.",
        category: main.slug,
      },
    };
  }
  return { ok: true, google: basicsRes, googleTypes, anyType, creation };
}

/** The row Google's answer makes. */
function newPlaceRow({ google: basicsRes, googleTypes, anyType }: Admitted): Record<string, unknown> {
  return {
    // The tile columns are the verifier's (MESITA-2189): strip whatever rode in
    // on basics, then store Google's own two through the verifier's patch — the
    // Details call that minted this row IS the first Reviews verification, so a
    // new profile reads its stars and review count at once (MESITA-2306). The
    // Instagram and Facebook counts stay empty until a Reviews reload.
    ...omitReviewsTileColumns({ ...basicsRes.basics }),
    // The switch on: the trigger picks the first allowed Google type as the
    // category, or `undefined` when none is allowed (MESITA-4681); naming
    // a not-allowed slug here would fail its catalog check.
    ...(anyType
      ? { category: null, category_label: googleTypes[0] ? humanizeCategorySlug(googleTypes[0]) : null }
      : googleTypes[0]
      ? {
        category: googleTypes[0],
        category_label: googleTypes[0] === basicsRes.basics.category
          ? basicsRes.basics.category_label
          : humanizeCategorySlug(googleTypes[0]),
      }
      : {}),
    google_source_types: googleTypes,
    ...googleReviewsAtCreate(basicsRes.basics),
    // Operating (MESITA-1239). businessStatus rides the envelope, not `basics`,
    // so the spread above does not carry it. Stored verbatim: reaching here
    // means it is not CLOSED_PERMANENTLY (refused above), but OPERATIONAL,
    // CLOSED_TEMPORARILY and null are three different facts and the box says
    // which. Stamped with the observation time so a stale claim cannot read as
    // current.
    business_state: basicsRes.businessStatus ?? null,
    business_state_at: basicsRes.businessStatus
      ? new Date().toISOString()
      : null,
  };
}

/** The first Google photo into storage; its public URL, or null. Enrich Images
 *  (function 6) later ranks and replaces the gallery. Created but
 *  not-yet-Enriched places still need ONE thumb in the app. Awaited so the row
 *  the caller just got already has a public URL. Mirror failure leaves the row
 *  without a photo (the asset row stays failed; Enrich mirrors it) and never
 *  fails the create. */
async function mirrorFirstPhoto(
  admin: SupabaseClient,
  supabaseUrl: string,
  placeId: string,
  firstPhoto: string,
  callerName: string,
): Promise<string | null> {
  try {
    const stored = await storeFirstPlaceImage(
      admin,
      supabaseUrl,
      placeId,
      firstPhoto,
    );
    if (stored.ok) return stored.url;
  } catch (err) {
    console.error(`[${callerName}/on-create] first-photo:`, err);
  }
  return null;
}

/** What a new place gets past the response, none of it holding the create. */
function startLaterReads(
  admin: SupabaseClient,
  placeId: string,
  { google: { basics }, creation }: Admitted,
  building: boolean,
  callerName: string,
): void {
  // One Foursquare branch match, after the place exists, without holding
  // the create response. A missing secret skips it. Deep Update retries a
  // place that is still unmatched. It writes place_foursquare, never the
  // places row the build's stamp guards.
  if (foursquareServiceKey()) {
    deferFoursquare(syncFoursquare(admin, placeId));
  }
  // Updation's "First after 0 views" levels run now, past the response
  // (MESITA-5285), unless the build started: no Update runs mid-build.
  const atCreate = updationAtCreate(creation);
  if (!building && anyAtCreate(atCreate)) {
    runInBackground(runUpdationAtCreate(admin, placeId, atCreate, callerName, {
      googlePlaceId: String(basics.google_place_id ?? ""),
      reviewPatch: googleReviewsAtCreate(basics),
    }));
  }
  // Visiting hours (MESITA-5363, Pato: "it should also be run on creation"):
  // a new place gets its table now (one Apify Google run for Popular Times,
  // else the AI estimate), unless a Deep Update at create builds it itself.
  // The build does not make it; it writes place_enrichment.
  if (building || !atCreate.deepUpdate) {
    runInBackground(
      buildVisitingHours(admin, placeId, { fetchGoogle: true, allowModel: true }).then((source) =>
        console.log(`[${callerName}/visiting-hours] ${placeId} source=${source}`)
      ),
    );
  }
}

export async function createMinimalPlace(opts: {
  admin: SupabaseClient;
  // The product caller's EF name — the log prefix for this create.
  callerName: string;
  googlePlaceId: string;
  /** The place_creation_payments row paying for this create (MESITA-5180):
   *  stamped on places.creation_payment_id so a retry finds its own place. */
  creationPaymentId?: string;
}): Promise<CreatePlaceOutcome> {
  const { admin, callerName, googlePlaceId } = opts;

  const admitted = await admitPlace(admin, googlePlaceId);
  if (!admitted.ok) return admitted;
  const { google: basicsRes, googleTypes } = admitted;
  const place = newPlaceRow(admitted);

  // ── 2) Persist the rows (in-process). The mint lands `building` (MESITA-6926):
  // no guest sees it until its first build ends, below. content_state is
  // ready so the build's claim can take it. ──
  // The first Google photo is mirrored after the insert; its short-lived URL
  // never lands on the row (MESITA-6204), so the insert carries no photos then.
  const firstPhoto = Array.isArray(place.photos) ? place.photos[0] : null;
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim();
  if (typeof firstPhoto === "string" && firstPhoto && supabaseUrl) place.photos = [];
  const saveRes = await savePlaceData(admin, place, "ready", {
    creationPaymentId: opts.creationPaymentId,
    placeState: BUILDING_STATE,
  });
  if (!saveRes.ok) {
    return { ok: false, status: saveRes.status, body: saveRes.body };
  }
  const saved = saveRes.saved;

  if (typeof firstPhoto === "string" && firstPhoto && supabaseUrl) {
    const url = await mirrorFirstPhoto(admin, supabaseUrl, saved.place_id, firstPhoto, callerName);
    if (url) place.photos = [url];
  }

  // ── CREATE stamps what it ran ───────────────────────────────────────────
  // ONE stamp, because liveness is a subprocess of Details now (MESITA-2027),
  // not a rung beside it: the gate above passed — the listing resolves and is
  // not permanently closed — and the spine the save just persisted IS the
  // observed effect. Best-effort (a stamp failure never fails a create).
  // Result: a fresh, healthy place reads 1/8 on the high-water the moment
  // it exists, stopped at serp. The door below stamps 7 and 8 too, but the
  // walk stops at the first gap, so they count only once an Enrich run
  // fills 2–6. Neither the meter nor `ready` makes it Enriched — only an
  // Enrich run's `enriched_at` does (MESITA-2154).
  await reportCrenupSteps(admin, saved.place_id, {
    details: stepDone(
      basicsRes.businessStatus
        ? `Google spine persisted at create; listing ${basicsRes.businessStatus}.`
        : "Google spine persisted at create; no business status stated.",
      { businessStatus: basicsRes.businessStatus, via: "create" },
    ),
  });

  // ── 7 DESCRIPTION + 8 EMBEDDING at the door (create-door-profile.ts).
  // Best-effort — nothing there ever fails the create. Awaited: the build
  // below stamps its version from the finished door profile.
  await writeDoorProfile(admin, {
    placeId: saved.place_id,
    name: saved.name,
    place,
    googleTypes,
    editorialSummary: basicsRes.editorialSummary,
    reservationEvidence: {
      googleReservable: basicsRes.googleReservable,
      bookingUrl: basicsRes.basics.opentable_url,
    },
    callerName,
  });

  // ── THE BUILD (MESITA-6926): Create runs the whole pipeline. The door
  // profile above is the fallback a failed build publishes; the Render run
  // (steps 1–8) replaces it and turns the place active when it lands
  // (enrich-write.ts → publishBuiltPlace). Started after the door's writes, so
  // the run's version stamp is taken from the finished door profile.
  const build = await startEnrichment(admin, { placeIds: [saved.place_id], trigger: "on_create" });
  if (!build.ok) {
    console.error(`[${callerName}/build] ${saved.place_id} did not start (${build.status}): ${build.error}`);
    await publishBuiltPlace(admin, saved.place_id);
  }

  startLaterReads(admin, saved.place_id, admitted, build.ok, callerName);
  return {
    ok: true,
    place: {
      id: saved.place_id,
      slug: saved.slug,
      name: saved.name,
      state: build.ok ? BUILDING_STATE : "active",
    },
    enrichment: {
      photoCount: Array.isArray(place.photos) ? place.photos.length : 0,
      building: build.ok,
    },
  };
}
