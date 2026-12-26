// THE NAME PIPELINE'S STAMP (MESITA-7944, split out of
// name-pipeline-google.ts): it resolves a Google hit onto the Mesita row
// holding the same google_place_id, gates what is left, and attaches the
// Mesita cards. The Google calls and the classifiers of their rows are
// name-pipeline-google.ts, which imports nothing from here.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { GeneralConfig } from "./discovery-config.ts";
import { clearsGeneralGate } from "./discovery-general-gate.ts";
import { evaluatePlaceForMap } from "./map-engine.ts";
import {
  isEnrichedPlace,
  type PlaceCategoryRow,
  withFamilyKeysList,
} from "../places/place-family-keys.ts";
import { PLACE_CARD_COLUMNS } from "../places/place-columns.ts";
import { fetchPlaceListing, type GoogleHit } from "../places/google-listing.ts";
import { googleStub } from "./google-stub.ts";
import type { LaneItem } from "./name-lane.ts";
import { gatedGoogleKind } from "./name-pipeline-google.ts";
import { readPlaces } from "../places/place-read.ts";
import { readByGoogleIds } from "../places/google-ids.ts";

export type ListedRow = {
  id: string;
  slug: string;
  google_place_id: string | null;
  name: string | null;
  /** Google's own label (MESITA-2828): Search's alias of the Mesita name. */
  google_name?: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  content_state: string | null;
  enriched_at: string | null;
  /** Premier's paid tier, 0..2: none · Premier · Max, old Max days only (MESITA-2925). */
  boost_tier?: number | null;
  business_state: string | null;
  google_review_count: number | null;
  google_stars_overall?: number | null;
  family_keys?: string[] | null;
  /** The About, read only for the few hits `nameGooglePlaces` returns. */
  description?: string | null;
};

/** A stored `boost_tier` as Premier's tier, 0..2; anything else reads 0. */
export function premierTier(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.trunc(v), 0), 2) : 0;
}

function listedToLane(row: ListedRow): LaneItem | null {
  const gid = row.google_place_id?.trim();
  if (!gid && !row.id) return null;
  return {
    placeId: gid ?? "",
    // Mesita display name (`places.name`), never the raw google_name column.
    mainText: String(row.name ?? ""),
    secondaryText: row.address ?? "",
    state: "web_listed",
    // Membership colour is the SERVER's answer on this lane too, so the
    // list dot and the map pin cannot disagree (Pato, 2026-08-29).
    // `enriched_at` set (MESITA-2154): a Created row reads gray here.
    enriched: isEnrichedPlace(row),
    // The Premier tag (MESITA-2925): the paid tier, never `enriched_at`.
    premierTier: premierTier(row.boost_tier),
    mesitaId: row.id,
    mesitaSlug: row.slug,
    lat: row.lat,
    lng: row.lng,
    businessStatus: row.business_state,
    reviewCount: row.google_review_count,
  };
}

/**
 * After a Google candidate resolves to a catalog row, the entity is Mesita's.
 * Label with `places.name`, not the Autocomplete / Text Search string.
 */
export function applyResolvedMesitaName(
  item: LaneItem,
  mesita: LaneItem,
): LaneItem {
  // A Text Search Location row that is a Mesita place is a place, not a
  // destination: it sheds the Location kind and type (MESITA-6175).
  const { kind: _kind, locationType: _locationType, ...rest } = item;
  return {
    ...rest,
    state: mesita.state,
    // The entity is Mesita's now, so its enrichment fact and its Premier
    // tier travel with it.
    enriched: mesita.enriched,
    premierTier: mesita.premierTier,
    mesitaId: mesita.mesitaId,
    mesitaSlug: mesita.mesitaSlug,
    lat: item.lat ?? mesita.lat,
    lng: item.lng ?? mesita.lng,
    mainText: mesita.mainText || item.mainText,
    secondaryText: mesita.secondaryText || item.secondaryText,
    // The entity is Mesita's now, so its State-box facts are the ones
    // Discovery > General judges — the operator's Active beats Google's.
    businessStatus: mesita.businessStatus ?? item.businessStatus ?? null,
    reviewCount: mesita.reviewCount ?? item.reviewCount ?? null,
  };
}

/** The columns a Google hit resolves onto: a Mesita row's lane fields and
 *  the Discovery › General inputs. */
export const LISTED_COLUMNS =
  "id, slug, google_place_id, name, google_name, address, lat, lng, content_state, enriched_at, boost_tier, business_state, google_review_count, google_stars_overall, family_keys";

/**
 * Which Google-only rows pay a Place Details call (MESITA-2881). Details
 * bills ~$20/1k on this mask, so a search never fires one per row
 * Autocomplete returned: a row whose listing the same request already
 * bought (Deep's Text Search) reuses it, and Details
 * runs only for the first `cap` rows left: the lane shows at most `cap`, so a
 * row past it was paid for and cut. A row past the cap carries no listing and
 * drops, like a row whose Details call failed.
 */
export function detailsTargets(
  ids: string[],
  known: Map<string, GoogleHit> | undefined,
  cap: number,
): { reused: Map<string, GoogleHit>; fetch: string[] } {
  const reused = new Map<string, GoogleHit>();
  const fetch: string[] = [];
  for (const id of ids) {
    if (reused.size + fetch.length >= cap) break;
    if (reused.has(id) || fetch.includes(id)) continue;
    const hit = known?.get(id);
    if (hit) reused.set(id, hit);
    else fetch.push(id);
  }
  return { reused, fetch };
}

export async function stampGoogleAgainstCatalog(
  items: LaneItem[],
  admin: SupabaseClient,
  apiKey: string,
  general: GeneralConfig,
  opts: {
    alreadyHasSignals?: boolean;
    locations?: boolean;
    known?: Map<string, GoogleHit>;
    detailsCap?: number;
  } = {},
): Promise<LaneItem[]> {
  const byGoogleId = new Map<string, ListedRow>();
  const missingIds = items
    .filter((p) => p.state === "not_in_mesita" && p.placeId)
    .map((p) => p.placeId);
  const extra = missingIds.length > 0
    ? await fetchListedByGoogleIds(admin, missingIds)
    : [];
  // A failed lookup is not "Mesita holds none": naming Mesita places
  // Google-only would offer to create what exists (MESITA-6175).
  if (extra === null) throw new MesitaLookupError();
  for (const row of extra) {
    if (row.google_place_id) byGoogleId.set(row.google_place_id, row);
  }

  const stamped = items.map((item) => {
    const row = byGoogleId.get(item.placeId);
    if (!row) return item;
    const mesita = listedToLane(row);
    if (!mesita) return item;
    return applyResolvedMesitaName(item, mesita);
  });

  if (opts.alreadyHasSignals) {
    return stamped
      .filter((p) => p.state !== "not_in_mesita" || Boolean(p.placeId))
      .filter((p) => clearsGeneralGate(general, p));
  }

  const googleOnly = stamped.filter((p) => p.state === "not_in_mesita");
  // On-Mesita rows never needed a Details call — their own columns answer
  // the gate. Google-only rows still do, and that same answer is their card
  // (MESITA-2678): Autocomplete alone gives a name and an address, so a
  // typed pick would land as a bare first card.
  if (googleOnly.length === 0) {
    return stamped.filter((p) => clearsGeneralGate(general, p));
  }
  const { reused, fetch: toFetch } = detailsTargets(
    googleOnly.map((p) => p.placeId),
    opts.known,
    opts.detailsCap ?? googleOnly.length,
  );
  const listingById = new Map<string, GoogleHit>(reused);
  await Promise.all(toFetch.map(async (placeId) => {
    const hit = await fetchPlaceListing(placeId, apiKey);
    if (hit) listingById.set(placeId, hit);
  }));
  return stamped.filter((p) => {
    if (p.state !== "not_in_mesita") return clearsGeneralGate(general, p);
    const hit = listingById.get(p.placeId);
    if (!hit) return false;
    const kind = gatedGoogleKind(
      evaluatePlaceForMap(hit.primaryType),
      opts.locations === true,
    );
    if (!kind || !clearsGeneralGate(general, { businessStatus: hit.businessStatus })) {
      return false;
    }
    if (kind === "location") {
      // A destination, not a business card (MESITA-2778): the pick anchors
      // the map on it, so it carries its point and its type, nothing else.
      p.kind = "location";
      p.locationType = hit.primaryType ?? undefined;
      if (hit.lat != null) p.lat = hit.lat;
      if (hit.lng != null) p.lng = hit.lng;
      return true;
    }
    if (p.lat == null && hit.lat != null) p.lat = hit.lat;
    if (p.lng == null && hit.lng != null) p.lng = hit.lng;
    p.card = googleStub(hit, null);
    // The Details numbers the guest bar's Popularity order reads (MESITA-2724).
    p.rating = hit.rating;
    p.reviewCount = hit.reviewCount;
    return true;
  });
}

/**
 * A Mesita row's card is its own catalog row (MESITA-2678), the card
 * projection the Map and the Feed send, so a picked Mesita place lands as
 * the card it would be in the carousel before any reload returns it. ONE
 * read for the few Mesita rows an answer holds, listed rows only. A failed
 * read keeps the answer; those rows simply carry no card.
 */
export async function attachMesitaCards(
  admin: SupabaseClient,
  items: LaneItem[],
): Promise<LaneItem[]> {
  const ids = [
    ...new Set(items.flatMap((item) => (item.mesitaId ? [item.mesitaId] : []))),
  ];
  if (ids.length === 0) return items;
  const { data, error } = await readPlaces(admin, PLACE_CARD_COLUMNS)
    .in("id", ids)
    .eq("state", "active");
  if (error) {
    console.error("[name-pipeline] mesita cards:", error.message);
    return items;
  }
  const rows = (data ?? []) as unknown as Array<
    PlaceCategoryRow & { id: string } & Record<string, unknown>
  >;
  const cards = new Map(withFamilyKeysList(rows).map((row) => [row.id, row]));
  return items.map((item) => {
    const card = item.mesitaId ? cards.get(item.mesitaId) : undefined;
    return card ? { ...item, mesitaCard: card } : item;
  });
}

/** The Mesita catalog read failed mid-search: the answer would show
 *  Mesita places as Google-only, so the search refuses instead. */
export class MesitaLookupError extends Error {
  constructor() {
    super("Mesita places lookup failed");
    this.name = "MesitaLookupError";
  }
}

/** The listed Mesita rows for these Google ids; null when the read failed. */
async function fetchListedByGoogleIds(
  admin: SupabaseClient,
  placeIds: string[],
): Promise<ListedRow[] | null> {
  // The path that resolves a Google hit onto a Mesita row: the lane fields
  // and the Discovery › General inputs.
  const { data, error } = await readByGoogleIds<ListedRow>(admin, placeIds, (column, values) =>
    readPlaces(admin, LISTED_COLUMNS).in(column, values).eq("state", "active"));
  if (error) {
    console.error("[name-pipeline] enrich:", error.message);
    return null;
  }
  return data ?? [];
}
