// admin-places-search · the admin catalog read (MESITA-5448): places by
// Google Place ID or the whole catalog in keyset batches, one row shape.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
// The id-scoped side read below is walked in chunks: an ALL run can carry
// far more ids than a 250-id paste, and an `in` list rides in the URL.
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { type StripeState } from "../business/payments-stripe-state.ts";
import { type PlaceStatesFacts, readPlaceStatesFacts } from "../places/place-states-read.ts";
import {
  isPlaceEnriched,
  isPlaceListed,
  isPlaceRequested,
  isPlaceSeeded,
} from "../places/place-state.ts";
import {
  emptyReviewFound,
  type ReviewFoundFlags,
  reviewFoundFromRow,
} from "../enrich/review-found.ts";
import { CRENUP_LABELS_IN_ORDER, CRENUP_TOTAL } from "../enrich/crenup-ladder.ts";
import { fetchPlaceProfileStatsMany } from "../social/place-activity-stats.ts";
import {
  operatorFunctionStates,
  type EnrichmentMap,
  type FunctionState,
} from "../places/schema-catalog.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { isUuid } from "../places/place-id.ts";
import { readPlaces } from "../places/place-read.ts";
import { readByGoogleIds } from "../places/google-ids.ts";

// ALL mode. PostgREST caps one response at db.max_rows (1000), so a batch
// is walked in pages rather than asked for in a single limit. ALL_MAX_ROWS
// bounds ONE call's payload, never the run: a full batch carries `next`, and
// the console asks again from there until the catalog is done.
const ALL_PAGE_SIZE = 500;
const ALL_MAX_ROWS = 2000;

/** One catalog read: `all` batches from `after`, else the pasted ids. */
export async function searchPlaces(
  admin: SupabaseClient,
  input: { all: boolean; googlePlaceIds: string[]; limit: number; after: unknown },
): Promise<Response> {
  const { all, googlePlaceIds, limit } = input;
  // The catalog table is the PIPELINE in one row — seeded → active → listed →
  // enriching → enriched. Everything except the id-scoped enrichment read
  // below lives on the places table (read through readPlaces), so no join is
  // required here.
  // google_place_id is the seeded spine; business_state is Google's
  // OPERATIONAL fact (Active).
  // Keep as a single string literal so supabase-js can type the select.
  const cols =
    "id, slug, name, google_name, google_place_id, category, category_label, state, address, photos, zone, google_stars_overall, google_review_count, content_state, enriched_at, boost_tier, reservations_enabled, request_count, business_state, business_state_at, closed_at, updated_at";
  let rows: Record<string, unknown>[] = [];
  // Only ALL mode reports it: a paste's count is the number of rows already
  // returned, and a second query would say nothing.
  let total: number | null = null;
  // ALL mode: where the next batch starts; null = the catalog is done.
  let next: string | null = null;

  if (all) {
    // Page by id — unique, so a page boundary can neither drop nor repeat a
    // place the way a shared `updated_at` or `name` could. The batch is
    // sorted by name below; the console sorts the assembled run again.
    const { count, error: countErr } = await readPlaces(admin, "id", { count: "exact", head: true });
    if (countErr) return json({ ok: false, error: `search_failed: ${countErr.message}` }, 500);
    total = count ?? 0;
    const after = input.after;
    if (after !== undefined && after !== null && !isUuid(after)) {
      return json({ ok: false, error: "after must be a place id" }, 400);
    }
    // Keyset by id, not offset: a place created mid-run can neither shift a
    // later batch nor be read twice.
    let cursor = typeof after === "string" ? after : null;
    while (rows.length < ALL_MAX_ROWS) {
      let q = readPlaces(admin, cols)
        .order("id", { ascending: true })
        .limit(Math.min(ALL_PAGE_SIZE, ALL_MAX_ROWS - rows.length));
      if (cursor) q = q.gt("id", cursor);
      const { data, error } = await q;
      if (error) return json({ ok: false, error: `search_failed: ${error.message}` }, 500);
      const page = (data ?? []) as Record<string, unknown>[];
      // Step by what CAME BACK, never by what was asked for. `db.max_rows`
      // can trim a page below ALL_PAGE_SIZE; the cursor is the last row
      // read, so a trimmed page leaves no hole.
      if (page.length === 0) break;
      rows.push(...page);
      cursor = String(page[page.length - 1].id);
    }
    next = rows.length >= ALL_MAX_ROWS ? cursor : null;
    rows.sort((a, b) =>
      String(a.name ?? "").localeCompare(String(b.name ?? ""), undefined, {
        sensitivity: "base",
      })
    );
  } else {
    const { data, error } = await readByGoogleIds<{ id: string; google_place_id: string | null }>(
      admin,
      googlePlaceIds,
      (column, values) => readPlaces(admin, cols).in(column, values).limit(limit),
    );
    if (error) return json({ ok: false, error: `search_failed: ${error.message}` }, 500);
    rows = (data ?? []) as Record<string, unknown>[];
  }

  // ── One id-scoped read for the flag that is NOT in the catalog batch. ──
  //
  // The CRENUP high-water (0-8, folded from place_enrichment_events by
  // crenupHighWater) is the completeness meter, NOT Enriched. Enriched is
  // `enriched_at` set (isPlaceEnriched, below). One fact, one table, one
  // number: there is no second completeness level.
  const ids = rows.map((v) => String(v.id)).filter(Boolean);

  // MESITA-1249: enrichment is READ, not folded — crenupHighWater/
  // crenupBlockedAt already ran once, at write time, in crenup-report.ts.
  // A separate id-scoped readPlaces read: this jsonb blob is heavy and only
  // two admin EFs need it, so the catalog batch above does not carry it (same
  // reasoning as details/google_reviews/popular_times staying out of
  // PLACE_CARD_COLUMNS, MESITA-1283).
  const enrichment = new Map<string, EnrichmentMap>();
  // Found flags are read as stored ({ raw: true }), not the computed columns
  // the catalog batch gets. Same read as the enrichment map so a catalog row can show the three Reviews states.
  const reviewFound = new Map<string, ReviewFoundFlags>();
  // Stripe (MESITA-3394, MESITA-3395): none · onboarding · charging in the
  // current Stripe mode. Read per chunk beside the enrichment read; a chunk
  // whose read fails leaves its places unknown ("?"), never "none".
  const stripeState = new Map<string, StripeState>();
  // Place States (docs/places/place-states.md, MESITA-3595): the raw facts Business › Admin's
  // Place States card reads, one query per table per chunk. The browser turns
  // them into chips with the shared moneyPlaceStates.
  const placeStates = new Map<string, PlaceStatesFacts>();
  const livemode = paymentsLivemode();
  for (const idPart of chunked(ids, ID_CHUNK)) {
    const [enrichmentRes, states] = await Promise.all([
      readPlaces(admin, "id, enrichment, google_found, instagram_found, facebook_found", { raw: true })
        .in("id", idPart),
      readPlaceStatesFacts(admin, idPart, livemode),
    ]);
    for (const [id, state] of states.stripe) stripeState.set(id, state);
    for (const [id, f] of states.facts) placeStates.set(id, f);
    // Best-effort: this lookup must never 500 the catalog. A failed read
    // or a missing/null row falls back to the CREATED-floor default below,
    // which reads as "less done than it is" — the safe direction for a state
    // column.
    if (enrichmentRes.error) {
      console.error("[search-places] places.enrichment:", enrichmentRes.error.message);
    }
    for (const r of (enrichmentRes.data ?? []) as Record<string, unknown>[]) {
      const id = String(r.id);
      if (r.enrichment) enrichment.set(id, r.enrichment as EnrichmentMap);
      reviewFound.set(id, reviewFoundFromRow(r));
    }
  }
  // Views · Likes (MESITA-2809): unique members per place_activity kind,
  // the same counts the place's Profile Stats box reads.
  const stats = await fetchPlaceProfileStatsMany(admin, ids);
  const EMPTY_ENRICHMENT: EnrichmentMap = { functions: {}, highWater: 0, blockedAt: null };

  // Trim photos to the first thumbnail to keep the payload small.
  // `name` is Google's name, copied from google_name (MESITA-6669).
  const places = rows.map((v) => {
    const id = String(v.id);
    const contentState = (v.content_state as string | null) ?? null;
    const label = String(v.name ?? "");
    return {
      id: v.id,
      slug: v.slug,
      name: label,
      google_place_id: (v.google_place_id as string | null) ?? null,
      google_name: (v.google_name as string | null) ?? null,
      category: v.category,
      category_label: v.category_label,
      state: v.state,
      address: v.address,
      zone: (v.zone as string | null) ?? null,
      google_stars_overall:
        typeof v.google_stars_overall === "number" ? v.google_stars_overall : null,
      google_review_count:
        typeof v.google_review_count === "number" ? v.google_review_count : null,
      ...reviewFound.get(id) ?? emptyReviewFound(),
      content_state: contentState,
      request_count: Number(v.request_count) || 0,
      // The state facts, in table order.
      seeded: isPlaceSeeded(v.google_place_id),
      // Google's OPERATIONAL fact — a FLAG, never a visibility gate.
      // NULL is silence, not "not operational".
      business_state: (v.business_state as string | null) ?? null,
      business_state_at: (v.business_state_at as string | null) ?? null,
      // Mesita's own Closed stamp (docs/closure/closure.md, MESITA-7325):
      // when staff closed the place; null while it is not closed.
      closed_at: (v.closed_at as string | null) ?? null,
      // The Listed fact. No extra read — `state` is already selected.
      listed: isPlaceListed(v.state),
      requested: isPlaceRequested({
        requestCount: v.request_count,
        enrichedAt: v.enriched_at,
      }),
      // THE Enriched fact (MESITA-2154): an Enrich run completed —
      // `enriched_at` set. Create never stamps it, so a Created place is
      // `enriched: false` here whatever its content_state or high-water.
      enriched: isPlaceEnriched(v.enriched_at),
      enriched_at: (v.enriched_at as string | null) ?? null,
      // Premier (MESITA-2925): the paid tier, 0 · 1 · 2 = Off · Premier ·
      // Max (old Max days only).
      boost_tier: typeof v.boost_tier === "number" ? v.boost_tier : null,
      // Stripe (MESITA-3394): true · false · null when its chunk's read failed.
      stripe_connected: stripeState.has(id) ? stripeState.get(id) === "charging" : null,
      // The Multiple Places filter (MESITA-3395): none · onboarding ·
      // charging · null when its chunk's read failed.
      stripe_state: stripeState.get(id) ?? null,
      // Reservations (docs/places/place-states.md): the guest Reserve CTA's switch.
      reservations_enabled: typeof v.reservations_enabled === "boolean" ? v.reservations_enabled : null,
      // Place States (MESITA-3595): owned · payments, each null
      // when its read failed.
      place_states: placeStates.get(id) ?? null,
      // Missing when the read failed — the table says "?", never a false 0.
      viewed: stats.get(id)?.viewed ?? null,
      saved: stats.get(id)?.saved ?? null,
      // CRENUP: how far the EIGHT-step ENRICH queue got, 0-8
      // (MESITA-1253). Not a count of functions that worked — the index of
      // the last function such that it and everything before it completed.
      // 0 is the seeded floor. Create stamps details (1), description (7)
      // and embedding (8) but never serp (2), and the walk stops at the
      // first gap — so a fresh Created place reads 1, stopped at serp. This
      // is the completeness meter, never the Enriched yes/no.
      enrich_crenup: (enrichment.get(id) ?? EMPTY_ENRICHMENT).highWater,
      enrich_crenup_total: CRENUP_TOTAL,
      // The function NAMES ride with the number so the client renders what the
      // server counted. Indexed BY FUNCTION NUMBER — labels[0] is the
      // CREATED floor label — so a
      // client reads labels[level] with no off-by-one. A client never keeps a
      // positional copy of this list: with no shared import, a reorder would
      // put the wrong name beside every row (MESITA-1222).
      enrich_crenup_labels: CRENUP_LABELS_IN_ORDER,
      // WHY it stopped, not just where. The number alone is ambiguous, and
      // MESITA-1243 made that bite at 0: function 1 now fails a place Google
      // reports permanently closed, so 0 means both "seeded, nothing tried"
      // and "we asked, and the listing is dead". Shipped from the same events
      // the high-water walks, so the two cannot disagree.
      enrich_crenup_blocked: (enrichment.get(id) ?? EMPTY_ENRICHMENT).blockedAt,
      // The per-function map (MESITA-1611) — same fold web-business's
      // Places list and business-place-get (place-overview.ts) already ship
      // as enrich_functions. The high-water above stops counting at the first
      // gap by design, so it alone cannot show a function that completed
      // AFTER an earlier one failed; this map can. OPTIONAL: guarded
      // because foldFunctionStateMap has no null check and throws on one.
      enrich_functions: (() => {
        const fnMap = (enrichment.get(id) ?? EMPTY_ENRICHMENT).functions;
        return fnMap && typeof fnMap === "object"
          ? operatorFunctionStates(fnMap as Partial<Record<string, FunctionState>>)
          : undefined;
      })(),
      photo: Array.isArray(v.photos) && v.photos.length > 0 ? v.photos[0] : null,
    };
  });

  // `total` and `next` are null outside ALL mode — see the declarations above.
  return json({ ok: true, places, total, next });
}
