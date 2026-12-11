// Shared create-place core — THE CREATE RUN (docs/create-enrich-edit/ladder.md, MESITA-2027): one
// run, synchronous, the front door.
//
// ONE LADDER, AND CREATE RUNS A SUBSET OF IT: 0, 1, 7, 8. Create used to
// number itself 1–5 while Enrich numbered itself 1–10, so `details` was step 3
// here and step 2 there — two answers to "which step is this". The numbers
// belong to the ladder now (crenup-ladder.ts); a caller simply runs fewer.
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
//                   Reservations, Mesita Name (through
//                   the mesita-name-door, gate D2) and the Semantic Summary.
//                   A later Enrich run's step 7 redoes it with rich grounding.
//   8 embedding   → embed-only: the Summary vector of what the
//                   door wrote, awaited in this same function.
//
// Details, Description and Embedding are SHARED with the ENRICH queue — create
// AWAITS its subfunctions; enrich runs each as its own tick. Create STAMPS
// what it ran so a fresh place reads its true rungs immediately and state
// accumulates across create and every later run under one rule.
//
// CREATE NEVER SEEDS THE ENRICHER (MESITA-1364). Every caller mints the ugly
// profile and stops. Enriched is `place_profiles.enriched_at` set (an Enrich
// run completed), never content_state: a Created place is shown (ready) but
// reads not-enriched everywhere — gray pin, outside the Mesita ring, out of
// Swipe and Catalog (MESITA-2154). Guests vote on the Enrich tab and the Crenup threshold seeds
// the queue (place-requests.ts); admin Enrich / Create+Enrich is a second
// call. The one exception is Updation's "First after 0 views" for Deep
// Enrich (updation-at-create.ts, MESITA-5285): it starts Enrich right after
// the create, past the response, and the reply says so in `enrichmentTriggered`.
//
// Callers: admin-place-create, consumer-place-create and business-place-create
// (and the paid add's place-create-payment.ts). All create IMMEDIATELY
// (MESITA-127/128 dropped the staggered queue); only auth and response
// shaping differ per EF.

import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { fetchGoogleBasics } from "../enrich/enrich-google-basics.ts";
import { deferFoursquare, foursquareServiceKey, syncFoursquare } from "../enrich/foursquare-places.ts";
import { storeFirstPlaceImage } from "./store-place-images.ts";
import { savePlaceData } from "./save-place.ts";
import { runPlaceEmbeddingsOnUpdate } from "./place-embeddings.ts";
import { synthesizeDoorProfile } from "./create-door-profile.ts";
import { applyInferredPlaceName } from "./place-name-door.ts";
import { writePlace } from "./place-doc.ts";
import { reportCrenupSteps, stepDone, stepFailed } from "../enrich/crenup-report.ts";
import { loadDiscoveryConfig } from "../discovery/discovery-config.ts";
import { evaluatePlaceForMap, floorOf } from "../discovery/map-engine.ts";
import { omitReviewsTileColumns } from "./reviews-state.ts";
import { googleTypesPrimaryFirst } from "../integrations/google/google-table-b.ts";
import { googlePlacesKeyOrNull } from "../integrations/google/google-places.ts";
import { humanizeCategorySlug } from "../core/parse-utils.ts";
import { mainGoogleCategoryOnMesita } from "./categories.ts";
import { loadEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { anyAtCreate, runUpdationAtCreate, updationAtCreate } from "./updation-at-create.ts";
import { buildVisitingHours } from "../discovery/visiting-hours-build.ts";
import { runInBackground } from "../core/background.ts";
import { decideReservations } from "../reservations/infer-place-reservations.ts";
import { googleMetricsFromDetails, reviewSourcePatch } from "../enrich/review-sources.ts";
import { readPlaces } from "./place-read.ts";
import { isPlaceListed } from "./place-state.ts";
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

export type CreatedPlace = {
  id: string;
  slug: string;
  name: string;
  state: string;
};

// The `enrichment` block every create response carries. `enrichmentTriggered`
// is true when Deep Enrich's first-after is 0 and Create started it at
// create (updation-at-create.ts); `enrichmentError` is always null; the
// shape stays for the admin client's read.
export type EnrichmentSummary = {
  photoCount: number;
  enrichmentTriggered: boolean;
  enrichmentError: string | null;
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
      enrichmentTriggered: false,
      enrichmentError: null,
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

/**
 * The one reader behind get-or-create (MESITA-2298): the Mesita row that
 * already owns a Google Place ID, or null. A query failure is NOT "not
 * found" — it throws, so the caller never creates a duplicate on a 42703.
 */
export async function findPlaceByGooglePlaceId(
  admin: SupabaseClient,
  googlePlaceId: string,
): Promise<CreatedPlace | null> {
  const { data, error } = await readPlaces(admin, "id, slug, name, state")
    .eq("google_place_id", googlePlaceId)
    .maybeSingle();
  if (error) throw new Error(`profiles lookup failed: ${error.message}`);
  return (data as CreatedPlace | null) ?? null;
}

export async function createMinimalPlace(opts: {
  admin: SupabaseClient;
  // The product caller's EF name — the log prefix for this create.
  callerName: string;
  googlePlaceId: string;
  /** The consumer app's minimum Google reviews (MESITA-4681); other apps pass none. */
  minGoogleReviews?: number;
  /** The place_creation_payments row paying for this create (MESITA-5180):
   *  stamped on places.creation_payment_id so a retry finds its own place. */
  creationPaymentId?: string;
}): Promise<CreatePlaceOutcome> {
  const { admin, callerName, googlePlaceId } = opts;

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
  // place_profiles BEFORE spending any budget. savePlaceData dedupes again as a race
  // guard; gating here keeps a duplicate click cheap. ──
  const existing = await findPlaceByGooglePlaceId(admin, googlePlaceId);
  if (existing && !isPlaceListed(existing.state)) {
    return { ok: false, status: 409, body: placeNotListedBody(existing) };
  }
  if (existing) {
    return {
      ok: false,
      status: 409,
      body: {
        ok: false,
        code: "place_already_exists",
        error: "This place is already on Mesita.",
        existing,
      },
    };
  }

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
  // ── Discovery › Map gate. Same allowlist as Search: type batteries +
  // rating/review/popularity floors. After Google, before persist. One ID, one 422
  // — a batch of creates never aborts as a unit. Config-read failure falls
  // back to discovery defaults rather than failing open.
  // Creation › "Allow places outside Atlas's Google categories" (MESITA-4681,
  // every app, off by default; a failed read is off): on, both type gates
  // below are skipped and the place lands on `undefined` when none of its
  // Google types is allowed. The floors still apply.
  const [map, creation] = await Promise.all([
    loadDiscoveryConfig(admin).then((c) => c.map),
    loadEnrichmentConfig(admin),
  ]);
  const anyType = creation.enrichAllowAnyGoogleCategory;
  const verdict = evaluatePlaceForMap(map, {
    primaryType: basicsRes.primaryType,
    rating: basicsRes.basics.google_stars_overall,
    reviewCount: basicsRes.basics.google_review_count,
  }, { anyType });
  if (!verdict.eligible) {
    return {
      ok: false,
      status: 422,
      // MESITA-5899: the floor's number rides beside the words, so a
      // guest's app writes the refusal in the guest's language.
      body: { ok: false, code: verdict.code, error: verdict.reason, values: floorOf(map, verdict.code) },
    };
  }
  const minReviews = opts.minGoogleReviews ?? 0;
  if (minReviews > 0 && (basicsRes.basics.google_review_count ?? 0) < minReviews) {
    return {
      ok: false,
      status: 422,
      body: {
        ok: false,
        code: "below_min_reviews",
        error: `Mesita adds places with at least ${minReviews} Google reviews.`,
        values: { min: minReviews },
      },
    };
  }

  // The tile columns are the
  // verifier's (MESITA-2189): strip whatever rode in on basics, then store
  // Google's own two through the verifier's patch — the Details call that
  // minted this row IS the first Reviews verification, so a new profile
  // reads its stars and review count at once (MESITA-2306). The Instagram
  // and Facebook counts stay empty until a Reviews reload.
  // Google's own types, primary first, are google_source_types; the taxonomy
  // trigger derives the Google categories (google_types, all of them kept to
  // the catalog) and the shown category from them (MESITA-2836).
  const googleTypes = googleTypesPrimaryFirst(basicsRes.primaryType, basicsRes.googleTypes);

  // ── Atlas gate (MESITA-2962): the main Google category must be enabled on
  // Mesita (catalog_membership.enabled). The Map gate reads the code map;
  // this reads the switch Atlas lists, so a category switched off there can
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

  const place: Record<string, unknown> = {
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

  // ── 2) Persist the minimal rows (in-process). The mint lands 'ready' with
  // enriched_at null — the ugly profile is viewable; Enriched stays no until
  // an Enricher run finishes. ──
  // The first Google photo is mirrored after the insert; its short-lived URL
  // never lands on the row (MESITA-6204), so the insert carries no photos then.
  const firstPhoto = Array.isArray(place.photos) ? place.photos[0] : null;
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim();
  if (typeof firstPhoto === "string" && firstPhoto && supabaseUrl) place.photos = [];
  const saveRes = await savePlaceData(admin, place, "ready", {
    creationPaymentId: opts.creationPaymentId,
  });
  if (!saveRes.ok) {
    return { ok: false, status: saveRes.status, body: saveRes.body };
  }
  const saved = saveRes.saved;


  // ── CREATE Details — first Google photo into storage ────────────────────
  // Enrich Images (function 6) later ranks and replaces the gallery. Created
  // but not-yet-Enriched place_profiles still need ONE thumb in the app. Awaited so
  // the row the caller just got already has a public URL. Mirror failure
  // leaves the row without a photo (the asset row stays failed; Enrich mirrors it) and never fails the create.
  if (typeof firstPhoto === "string" && firstPhoto && supabaseUrl) {
    try {
      const stored = await storeFirstPlaceImage(
        admin,
        supabaseUrl,
        saved.place_id,
        firstPhoto,
      );
      if (stored.ok) place.photos = [stored.url];
    } catch (err) {
      console.error(`[${callerName}/on-create] first-photo:`, err);
    }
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

  // ── 7 DESCRIPTION + 8 EMBEDDING at the door (§8.4 v4, gate D1) ─────────
  // Best-effort — nothing here ever fails the create.
  // The Reserve seed (MESITA-3623). Without the door's model read it still
  // lands from Google and the booking link, so the column's default (on)
  // never stands in for an answer.
  const reservationEvidence = {
    googleReservable: basicsRes.googleReservable,
    bookingUrl: basicsRes.basics.opentable_url,
  };
  let reservationsSeeded = false;
  try {
    const openaiKey = Deno.env.get("OPENAI_KEY")?.trim();
    if (openaiKey) {
      const door = await synthesizeDoorProfile(admin, openaiKey, {
        name: saved.name,
        address: (place.address ?? null) as string | null,
        zone: (place.zone ?? null) as string | null,
        city: (place.city ?? null) as string | null,
        googleTypes,
        // Google's blurb rides the envelope, not `basics` — it is a
        // classifier input, not a place_profiles column (MESITA-2144).
        editorialSummary: basicsRes.editorialSummary,
        priceLevel: typeof place.price_level === "number"
          ? place.price_level
          : null,
      });
      if (door) {
        const patch: Record<string, unknown> = {};
        // Mesita tags (MESITA-2790): the door's slugs, already validated
        // against place_tags, land in `tags`; every Enrich replaces them.
        // Categories and families are the trigger's and the view's (MESITA-2836).
        if (door.description) patch.description = door.description;
        if (door.tags) patch.tags = door.tags;
        // Mesita Families (MESITA-2891): the door's 1–5, or none for a
        // not-enabled main Google category; a useless reply writes nothing.
        if (door.families !== undefined) patch.family_keys = door.families;
        // Mesita Zone (MESITA-2937): the door's inference replaces the
        // Google neighborhood the spine seeded; none keeps the seed.
        if (door.zone) patch.zone = door.zone;
        // The seed for a place nobody has answered for yet; an operator's
        // channel pick supersedes it from then on (MESITA-1737). Google's
        // answer, then a booking link, then the model; a miss is off
        // (MESITA-3623).
        patch.reservations_enabled = decideReservations({
          ...reservationEvidence,
          modelSaysLikely: door.reservationsLikely,
        });
        if (door.semanticSummary) {
          patch.embedding_source_text = door.semanticSummary;
        }
        const doorWrite = await writePlace(admin, {
          mode: "update",
          id: saved.place_id,
          patch,
        });
        reservationsSeeded = doorWrite.ok;
        if (door.mesitaNameCandidate) {
          const named = await applyInferredPlaceName(
            admin,
            saved.place_id,
            door.mesitaNameCandidate,
          );
          if (!["written", "unchanged", "operator"].includes(named.reason)) {
            console.error(JSON.stringify({ fn: "create-place", step: "name_door", placeId: saved.place_id, reason: named.reason, error: named.error ?? null }));
          }
        }
        await reportCrenupSteps(admin, saved.place_id, {
          description: doorWrite.ok
            ? stepDone(
              `Door Description — ${door.tags?.length ?? 0} Mesita tag(s), ` +
                `Mesita Name + Semantic Summary inferred.`,
              { via: "create" },
            )
            : stepFailed(
              `Door Description persist failed — ${
                doorWrite.ok ? "" : doorWrite.error
              }`,
            ),
        });
      }
    }
    if (!reservationsSeeded) {
      await writePlace(admin, {
        mode: "update",
        id: saved.place_id,
        patch: { reservations_enabled: decideReservations(reservationEvidence) },
      });
    }
    // 8 EMBEDDING — embed-only summary vector of what the door just wrote; the
    // embedding stamp lands where the vector write is observed
    // (place-embeddings).
    await runPlaceEmbeddingsOnUpdate(
      admin,
      saved.place_id,
      Deno.env.get("OPENAI_KEY")?.trim(),
      `${callerName}/on-create`,
      "create",
      "stored",
    );
  } catch (err) {
    console.error(`[${callerName}/on-create] door:`, err);
  }

  // No Enricher seed here unless Deep Enrich's first-after is 0 (below);
  // otherwise views or a later admin Enrich call start it.
  // One Foursquare branch match, after the place exists, without holding
  // the create response. A missing secret skips it. Deep Update retries a
  // place that is still unmatched.
  if (foursquareServiceKey()) {
    deferFoursquare(syncFoursquare(admin, saved.place_id));
  }
  // Updation's "First after 0 views" levels run now, past the response
  // (MESITA-5285).
  const atCreate = updationAtCreate(creation);
  if (anyAtCreate(atCreate)) {
    runInBackground(runUpdationAtCreate(admin, saved.place_id, atCreate, callerName, {
      googlePlaceId: String(place.google_place_id ?? ""),
      reviewPatch: googleReviewsAtCreate(basicsRes.basics),
    }));
  }
  // Visiting hours (MESITA-5363, Pato: "it should also be run on creation"):
  // a new place gets its table now, not at its first Deep Update (50 views
  // away): one Apify Google run for Popular Times, else the AI estimate.
  // A Deep Update at create builds it itself, unless Deep Enrich starts and
  // skips it.
  if (!atCreate.deepUpdate || atCreate.deepEnrich) {
    runInBackground(
      buildVisitingHours(admin, saved.place_id, { fetchGoogle: true, allowModel: true }).then((source) =>
        console.log(`[${callerName}/visiting-hours] ${saved.place_id} source=${source}`)
      ),
    );
  }
  return {
    ok: true,
    place: {
      id: saved.place_id,
      slug: saved.slug,
      name: saved.name,
      state: saved.state,
    },
    enrichment: {
      photoCount: Array.isArray(place.photos) ? place.photos.length : 0,
      enrichmentTriggered: atCreate.deepEnrich,
      enrichmentError: null,
    },
  };
}
