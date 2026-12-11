"use server";

import { efInvoke } from "@/lib/supabase-ef";
import { enrichmentView } from "@/lib/place-enriched";
import { type ReviewFoundFlags, reviewFoundFlags } from "@/lib/review-found";
import type { PlaceStatesFacts } from "./place-state-cells";
import {
  enrichOutcomes,
  readEnrichBlocked,
  type EnrichOutcome,
  type EnrichStart,
} from "./enrich-outcome";
import { MAX_CATALOG_BATCHES } from "./search-tab-constants";

// ════════════════════════════════════════════════════════════════════════
// Places — a super-admin drives MANY places at once through the admin-* edge
// functions. The operator's JWT email is in super_admins, which is the whole
// gate _shared/core/auth.ts applies.
//
// Single Place (`manage-single`) imports them from here rather than owning a
// copy — ONE caller set, so the two pages cannot drift on what a button does.
// Neither page edits a place: a place opens in the Business app
// (apps/web-business, MESITA-3104), reached through lib/business-url.ts.
// ════════════════════════════════════════════════════════════════════════

// `code` is the EF's machine-readable failure (efInvoke already keeps it off
// `body.code`). Optional because most call sites only ever show a sentence.
type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string | null };

// ── Place search ─────────────────────────────────────────────────────────

/** One Crenup function's state, as the EF's shared fold ships it (the same
 *  shape web-business's EnrichFunctionState had before MESITA-2089 deleted
 *  that app). */
export type EnrichFunctionState = {
  state: "pending" | "completed" | "failed";
  at: string | null;
  detail: string | null;
};

export type PlaceHit = {
  id: string;
  slug: string | null;
  /** The place's name: Google's (MESITA-6669). */
  name: string;
  /** Google's own label. The catalog table shows THIS, not `name`. */
  google_name: string | null;
  category: string | null;
  state: string | null;
  address: string | null;
  google_stars_overall: number | null;
  google_review_count: number | null;
  content_state: string | null;
  // ── The state facts (labels: Created · Pulsing · Enriching · Enriched ·
  //    Disabled · Stripe). All derived (or
  //    projected) in admin-places-search, except Enriching which is
  //    content_state generating (MESITA-453 whole-pipeline). Disabled is
  //    `!listed`: the operator's off switch.
  /** Google Place ID spine — used to match a Mesita Search paste. */
  google_place_id: string | null;
  /** google_place_id present — the identity spine every run starts from. */
  seeded: boolean;
  /** A guest can reach it: places.state, per the consumer RLS policy. */
  listed: boolean;
  /** Guest request count — enrich threshold only; not shown in state tables. */
  request_count: number;
  /** Enricher pipeline mid-flight (content_state generating). */
  enriching: boolean;
  /** THE Enriched fact (MESITA-2154): an Enrich run completed —
   *  `enriched_at` set, shipped by the EF as `enriched`. Never the
   *  high-water below, never content_state: a Created place is not enriched. */
  enriched: boolean;
  /** When the last Enrich run completed; null for a Created place. */
  enriched_at: string | null;
  /** Premier (MESITA-2925, was Boost — MESITA-2809): the paid tier,
   *  0 · 1 · 2 = Off · Pro · Max. Null when the payload does not
   *  carry it. */
  boost_tier?: number | null;
  /** Reservations (docs/atlas/place-states.md): the guest Reserve CTA's switch; null = not
   *  read. */
  reservations_enabled?: boolean | null;
  /** The raw Place States facts (MESITA-3595), per group; null = not read.
   *  Chips come from placeStateChips (place-state-cells.ts), the same
   *  calculation as Business › Admin. */
  place_states?: PlaceStatesFacts | null;
  /** Unique members who viewed / liked (saved) it. Null = not read. */
  viewed?: number | null;
  saved?: number | null;
  /** Operating (MESITA-1239): Google's businessStatus, verbatim. NULL = Google
   *  is silent, which is a third state and not OPERATIONAL. A FLAG, never a
   *  visibility gate — Listed above is the gate. */
  business_state: string | null;
  /** CRENUP: how far the eight-step queue got, 0-8 — the completeness
   *  meter, not the Enriched yes/no. 0 means it never started — or the place
   *  predates piece reporting and has no events. A Created place reads 1. */
  enrich_crenup: number;
  /** The per-function map (MESITA-1611), keyed by Crenup function. Absent
   *  means the payload predates the field — the high-water above is still
   *  the fallback, and it alone cannot show a function that completed AFTER
   *  an earlier one failed, which is exactly the gap this map closes. */
  enrich_functions?: Record<string, EnrichFunctionState> | null;
} & ReviewFoundFlags;

// The search EF only guarantees id/name — every other field may be absent,
// hence the defensive `?? null` normalization below.
type RawPlaceHit = Pick<PlaceHit, "id" | "name"> & Partial<Omit<PlaceHit, "id" | "name">>;

function normalizePlaceHit(raw: RawPlaceHit): PlaceHit {
  const contentState = raw.content_state ?? null;
  return {
    id: raw.id,
    slug: raw.slug ?? null,
    name: raw.name,
    google_name: raw.google_name ?? null,
    category: raw.category ?? null,
    state: raw.state ?? null,
    address: raw.address ?? null,
    google_stars_overall:
      typeof raw.google_stars_overall === "number" ? raw.google_stars_overall : null,
    google_review_count:
      typeof raw.google_review_count === "number" ? raw.google_review_count : null,
    ...reviewFoundFlags(raw),
    content_state: contentState,
    ...enrichmentView({ ...raw, content_state: contentState }),
    enriched_at: typeof raw.enriched_at === "string" ? raw.enriched_at : null,
    boost_tier: typeof raw.boost_tier === "number" ? raw.boost_tier : null,
    // A missing field (an EF older than this client) reads "?", never "no".
    reservations_enabled:
      typeof raw.reservations_enabled === "boolean" ? raw.reservations_enabled : null,
    place_states: raw.place_states && typeof raw.place_states === "object" ? raw.place_states : null,
    viewed: typeof raw.viewed === "number" ? raw.viewed : null,
    saved: typeof raw.saved === "number" ? raw.saved : null,
    google_place_id: raw.google_place_id ?? null,
    seeded: raw.seeded ?? false,
    listed: raw.listed ?? false,
    request_count:
      typeof raw.request_count === "number" && Number.isFinite(raw.request_count)
        ? raw.request_count
        : 0,
    business_state:
      typeof raw.business_state === "string" ? raw.business_state : null,
    // The eight-step ladder's high-water, 0-8, as the EF counts it. Absent
    // reads 0 (never started), never a guessed rung.
    enrich_crenup: raw.enrich_crenup ?? 0,
    // Same posture: absent stays absent so the strip knows to fall back to
    // the high-water, rather than a fabricated empty map reading as "nothing
    // has run yet".
    enrich_functions: raw.enrich_functions ?? null,
  };
}

/** Mesita catalog lookup by Google Place IDs — read-only, no create/enrich. */
export async function searchPlacesByGoogleIds(
  googlePlaceIds: string[],
): Promise<Result<PlaceHit[]>> {
  const ids = googlePlaceIds.map((id) => id.trim()).filter((id) => id.length >= 18);
  if (ids.length === 0) return { ok: true, data: [] };
  const r = await efInvoke<{ places: RawPlaceHit[] }>("admin-places-search", {
    googlePlaceIds: ids.slice(0, 250),
    limit: Math.min(ids.length, 250),
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: (r.data.places ?? []).map(normalizePlaceHit) };
}

type AllBatch = { places: RawPlaceHit[]; total?: number | null; next?: string | null };

/**
 * One batch of the catalog (up to 2,000 places), by id after `after`.
 * Mesita Search loops this from the browser so a failed batch keeps the
 * rows already loaded and Retry resumes from the cursor (MESITA-3942).
 * `next` is null once the catalog is done.
 */
export async function listPlacesBatch(
  after?: string | null,
): Promise<Result<{ places: PlaceHit[]; total: number | null; next: string | null }>> {
  const body: { all: true; after?: string } = after ? { all: true, after } : { all: true };
  const r = await efInvoke<AllBatch>("admin-places-search", body);
  if (!r.ok) return { ok: false, error: r.error };
  const next: string | null = typeof r.data.next === "string" ? r.data.next : null;
  return {
    ok: true,
    data: {
      places: (r.data.places ?? []).map(normalizePlaceHit),
      total: typeof r.data.total === "number" ? r.data.total : null,
      // An EF without `next` (older than this client) answers one batch.
      next: next && next !== after ? next : null,
    },
  };
}

/**
 * Every place on Mesita, sorted by name — Manage Single's empty search.
 * Loops listPlacesBatch until `next` is null, so the state filters cover
 * every place (MESITA-3595). `total` rides beside the rows, so a run that
 * stops short can say so. Any failed batch is an error: a partial catalogue
 * would read the missing places as not on Mesita (Single Place's page sets
 * maxDuration for the whole loop).
 */
export async function listAllPlaces(): Promise<
  Result<{ places: PlaceHit[]; total: number }>
> {
  const places: PlaceHit[] = [];
  let total: number | null = null;
  let after: string | null = null;
  for (let batch = 0; batch < MAX_CATALOG_BATCHES; batch++) {
    const r = await listPlacesBatch(after);
    if (!r.ok) return { ok: false, error: r.error };
    places.push(...r.data.places);
    if (r.data.total !== null) total = Math.max(total ?? 0, r.data.total);
    if (!r.data.next) break;
    after = r.data.next;
  }
  places.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return { ok: true, data: { places, total: total ?? places.length } };
}

// ── State writes ─────────────────────────────────────────────────────────
// Every setter is fire-and-check: the batch rows report ok/error and re-read
// the catalog afterwards, so none of them needs the place row back.

/** Listed is the guest-visibility gate: places.state, which is what the
 *  consumer RLS policy places_select_public_visible gates every guest read
 *  on. Unlisting removes the place from browse, search, and any shared link
 *  at once. Its own admin door (admin-place-listed-set). */
export async function setPlaceListed(
  placeId: string,
  listed: boolean,
): Promise<Result<true>> {
  const r = await efInvoke<unknown>("admin-place-listed-set", {
    placeId,
    listed,
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: true };
}

// Verified and Partnered are read-only here (MESITA-1664); their write doors
// were retired with the business console (MESITA-2090). Google's business
// status is display-only. Disable is the operator write
// (admin-place-listed-set).

/** Soft delete: writes places.state = 'archived' — the terminal value
 *  admin-place-listed-set's own header reserves for this. Reversible
 *  only by a direct DB edit, never by any UI action, which is the whole
 *  point of the distinct state from 'paused' (a List/Unlist toggle). */
export async function deletePlace(placeId: string): Promise<Result<true>> {
  const r = await efInvoke<unknown>("admin-place-delete", { placeId });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: true };
}

// ── Enrich ───────────────────────────────────────────────────────────────

// Start enrichment. One place starts enrich single place. A list starts
// enrich multiple places once, and Render decides how many run at once.
// The row reports the start, not the finish. There is one Enrich
// (MESITA-2799): the whole pipeline, replacing what it finds. A 409 that
// started nothing carries `blocked` (every place owned, or every place already
// enriching), so a list reads those places skipped, not failed (MESITA-6008).
export async function enrichPlaces(placeIds: string[]): Promise<EnrichStart> {
  const ids = placeIds.map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) return { ok: false, error: "Missing placeId" };
  const r = await efInvoke<{ enrichmentTriggered: boolean; skipped?: string[] }>(
    "admin-place-enrich",
    ids.length === 1 ? { projectId: ids[0] } : { placeIds: ids },
  );
  if (!r.ok) {
    const blocked = r.status === 409 ? readEnrichBlocked(r.data) : undefined;
    return blocked ? { ok: false, error: r.error, blocked } : { ok: false, error: r.error };
  }
  return { ok: true, data: { skipped: Array.isArray(r.data.skipped) ? r.data.skipped : [] } };
}

export async function enrichPlace(placeId: string): Promise<Result<true>> {
  const r = await enrichPlaces([placeId]);
  return r.ok ? { ok: true, data: true } : r;
}

// ── Update (Google factuals, never the photos, MESITA-3931) ──

/** Update Reviews for one place (admin-place-reviews-update,
 *  MESITA-3159): Google stars, the Apify review list, Instagram and Facebook
 *  followers. */
export async function updatePlaceReviews(placeId: string): Promise<Result<true>> {
  const id = placeId.trim();
  if (!id) return { ok: false, error: "Missing placeId" };
  const r = await efInvoke<{ lastSyncedAt?: string }>("admin-place-reviews-update", { placeId: id });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: true };
}

export async function updatePlaceGoogle(placeId: string): Promise<Result<true>> {
  const id = placeId.trim();
  if (!id) return { ok: false, error: "Missing placeId" };
  const r = await efInvoke<{ updatedAt: string }>("admin-place-google-update", {
    placeId: id,
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: true };
}

// ── Name searches (Single Place › Find, MESITA-2116 · MESITA-2124) ───────

/** One row as admin-places-suggest ships it, in any mode. `placeId` is
 *  the Google Place ID (empty on a Mesita row that has none); `mesitaId`
 *  rides only a row resolved to — or drawn from — a Mesita place. */
export type SuggestHit = {
  placeId: string;
  mainText: string;
  secondaryText: string;
  state: "not_in_mesita" | "web_listed";
  mesitaId?: string;
};

async function suggestPlacesIn(
  mode: "fast",
  input: string,
  sessionToken: string,
): Promise<Result<SuggestHit[]>> {
  const q = input.trim();
  if (q.length < 2) return { ok: true, data: [] };
  const r = await efInvoke<{ predictions: SuggestHit[] }>("admin-places-suggest", {
    input: q,
    sessionToken,
    mode,
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: r.data.predictions ?? [] };
}

/** Google Places Autocomplete Search for a name — the lane's `fast` mode,
 *  Autocomplete alone. Discovery › General cuts it as it cuts every Google
 *  lane. */
export async function autocompleteGooglePlaces(
  input: string,
  sessionToken: string,
): Promise<Result<SuggestHit[]>> {
  return suggestPlacesIn("fast", input, sessionToken);
}

// ── Create (the Create box and Single Place) ─────────────────────────────
// Each Google Place ID runs through admin-place-create, which fetches
// Google data and persists the ugly profile (ready, not Enriched). Enricher is
// not queued — Enrich is a second call. Callers invoke this once per Place ID.

type CreatePlaceOk = {
  ok: true;
  placeId: string;
  name: string;
  /** Already on Mesita — the batch continues; this row was not re-created. */
  alreadyExisted: boolean;
  /** The create call enqueued async enrichment (Enricher cron pipeline). */
  enrichmentTriggered: boolean;
};
type CreatePlaceErr = { ok: false; error: string };
type CreatePlaceResult = CreatePlaceOk | CreatePlaceErr;

type CreatedPlace = {
  id?: string;
  name?: string;
};

type CreatePlaceResponse = {
  place?: CreatedPlace;
  enrichment?: {
    enrichmentTriggered?: boolean;
  };
};

type CreatePlaceErrorBody = {
  existing?: { id?: string; name?: string };
};

export async function createPlaceFromGooglePlaceId(
  placeId: string,
  opts: {
    /** The create an OPEN caused (a Google-only row's name on Find): the EF
     *  gates it on Creation › "Create the profile on open · admin app". */
    onOpen?: boolean;
  } = {},
): Promise<CreatePlaceResult> {
  const id = (placeId ?? "").toString().trim();
  if (!id) return { ok: false, error: "Empty Place ID" };

  const r = await efInvoke<CreatePlaceResponse>("admin-place-create", {
    placeId: id,
    ...(opts.onOpen ? { onOpen: true } : {}),
  });
  if (!r.ok) {
    // Duplicate error responses carry an `existing` object.
    const body = (r.data ?? {}) as CreatePlaceErrorBody;
    if (r.status === 409 && r.code === "place_already_exists") {
      const existingId = body.existing?.id;
      if (!existingId) {
        return { ok: false, error: "This place is already on Mesita." };
      }
      return {
        ok: true,
        alreadyExisted: true,
        placeId: existingId,
        name: body.existing?.name ?? "(already on Mesita)",
        enrichmentTriggered: false,
      };
    }
    return { ok: false, error: r.error };
  }

  const place = r.data.place;
  if (!place?.id) return { ok: false, error: "No place returned" };
  return {
    ok: true,
    alreadyExisted: false,
    placeId: place.id,
    name: place.name ?? "(unnamed)",
    enrichmentTriggered: r.data.enrichment?.enrichmentTriggered ?? false,
  };
}

// ── Batches (Multiple Places, MESITA-3085) ───────────────────────────────
// The browser runs server actions ONE AT A TIME, so a box that fans out one
// action per row runs its rows in series however it awaits them. Each box
// run is therefore ONE action that calls every edge function at once and
// returns one result per id. Render, not this page, decides how many
// enrichments run together.

/** The most places one Enrich start carries: ENRICH_MAX_PLACES in
 *  supabase/functions/_shared/enrich/enrich-start.ts, which refuses the whole call
 *  past it. */
const ENRICH_CHUNK = 50;

function thrown(err: unknown): string {
  return err instanceof Error ? err.message : "Unexpected error";
}

/** Create every Google Place ID at once. Keyed by the Google Place ID. */
export async function createPlacesFromGooglePlaceIds(
  googlePlaceIds: string[],
): Promise<Record<string, CreatePlaceResult>> {
  const rows = await Promise.all(
    googlePlaceIds.map(async (id) => {
      const r = await createPlaceFromGooglePlaceId(id).catch(
        (err: unknown): CreatePlaceResult => ({ ok: false, error: thrown(err) }),
      );
      return [id, r] as const;
    }),
  );
  return Object.fromEntries(rows);
}

/** Enable, Disable, Delete, Update Google or Update Reviews every place at
 *  once. Keyed by the Mesita place id. */
export async function writePlaces(
  placeIds: string[],
  action: "list" | "unlist" | "delete" | "google-update" | "reviews-update",
): Promise<Record<string, Result<true>>> {
  const rows = await Promise.all(
    placeIds.map(async (id) => {
      const call =
        action === "google-update"
          ? updatePlaceGoogle(id)
          : action === "reviews-update"
            ? updatePlaceReviews(id)
            : action === "delete"
            ? deletePlace(id)
            : setPlaceListed(id, action === "list");
      const r = await call.catch(
        (err: unknown): Result<true> => ({ ok: false, error: thrown(err) }),
      );
      return [id, r] as const;
    }),
  );
  return Object.fromEntries(rows);
}

/** Start Deep Enrich for every place: all chunks of ENRICH_CHUNK at once.
 *  Keyed by the Mesita place id; a place the EF skipped (an owner, or a run
 *  already holds it) reads "skipped", never "started". */
export async function enrichPlacesAll(
  placeIds: string[],
): Promise<Record<string, EnrichOutcome>> {
  const chunks: string[][] = [];
  for (let i = 0; i < placeIds.length; i += ENRICH_CHUNK) {
    chunks.push(placeIds.slice(i, i + ENRICH_CHUNK));
  }
  const rows = await Promise.all(
    chunks.map(async (chunk) => {
      const r = await enrichPlaces(chunk).catch(
        (err: unknown) => ({ ok: false as const, error: thrown(err) }),
      );
      return enrichOutcomes(chunk, r);
    }),
  );
  return Object.fromEntries(rows.flat());
}

// ── Re-pick families (MESITA-4238) ─────────────────────────────────────────

export type RepickRow = {
  place_id: string;
  name: string;
  main_category: string | null;
  before: string[] | null;
  after: string[] | null;
  outcome: "written" | "skipped" | "kept" | "failed" | "proposed";
  reason?: string;
  error?: string;
};

export type RepickReply = {
  run_id: string;
  dry_run: boolean;
  model: string;
  rows: RepickRow[];
  counts: Record<string, number>;
  next_cursor: string | null;
  done: boolean;
  total?: number;
};

/** One call to admin-families-repick: a dry-run count or one live batch. */
export async function repickFamilies(body: {
  dryRun?: boolean;
  cursor?: string | null;
  batch?: number;
  run_id?: string;
  place_ids?: string[];
}): Promise<Result<RepickReply>> {
  const r = await efInvoke<RepickReply>("admin-families-repick", body);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, data: r.data };
}
