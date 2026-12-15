// THE AREA POOL'S SHAPE (split from area-pipeline.ts, MESITA-7031): a Mesita
// row as an Area candidate, and the place and summary every pool returns.

import { type AreaCandidate, type AreaDiagnostics, type AreaLocation } from "./area-score.ts";
import { haversineKm } from "../core/geo.ts";
import { familiesForPlace } from "../places/place-taxonomy.ts";
import { finiteOrNull } from "../core/input.ts";
import { availability, placeZone } from "../core/local-time.ts";
import type { RecipeRow } from "./discovery-recipes.ts";

/** Which pipeline runs: the Map (the Search tab) or the Catalog (Home),
 *  MESITA-2909. Chat ranks like the Catalog. */
export type AreaSurface = "map" | "catalog";

/** A Mesita row in the pool: active and ready. */
export type PoolRow = Record<string, unknown> & {
  id: string;
  lat?: number | null;
  lng?: number | null;
};

/** A Mesita row as an Area candidate. */
export function mesitaCandidate(row: Record<string, unknown>): AreaCandidate {
  return {
    id: String(row.id ?? ""),
    lat: finiteOrNull(row.lat),
    lng: finiteOrNull(row.lng),
    rating: finiteOrNull(row.google_stars_overall),
    reviewCount: finiteOrNull(row.google_review_count),
    foursquarePopularity: finiteOrNull(row.foursquare_popularity),
    familyKeys: familiesForPlace(row),
    source: "mesita",
    ready: 1,
    reviews: null,
    premierTier: finiteOrNull(row.boost_tier) ?? 0,
    timingX: availabilityOf(row),
  };
}

/** Timing's x (MESITA-5250, MESITA-5421): the row's Rush now, five periods from this hour,
 *  read from its weekly `hours` on its own zone's clock. Null when it has no
 *  hours (Timing reads the 0.01 floor). */
export function availabilityOf(row: Record<string, unknown>, at: Date = new Date()): number | null {
  // Visiting hours (MESITA-5287) weight each usable hour by how busy it is.
  return availability(row.hours, placeZone(row), at, row.visiting_hours ?? null);
}

/** The breakdown a pool place carries (diagnostics only, no card draws it). */
type AreaPoolDiagnostics = AreaDiagnostics & {
  /** Km from the anchor, 1 decimal; null with no point (MESITA-2830). */
  distanceKm: number | null;
  /** The half distance Proximity read (km); null on the Map (MESITA-2909). */
  halfKm: number | null;
};

/** `ad: true` when a Premier place (tier 1, or 2 for old Max days) sits in
 *  an ad slot (the Inorganic lane, MESITA-4454): the only places that wear
 *  the blue seal (every Premier place reads "Promoted", MESITA-6389). A place with no plan can fill an ad slot
 *  too (MESITA-5150) and shows as a plain card. */
export type AreaPoolPlace = Record<string, unknown> & {
  id: string;
  area: AreaPoolDiagnostics;
  ad?: true;
  /** The recipe row that scored this card (MESITA-4517); the score tag
   *  names it. */
  lane?: RecipeRow;
};

export type AreaPoolSummary = {
  /** Mesita rows the pipeline read, before its gates. */
  read: number;
  /** Rows that passed the gates and were ranked, before any cut. */
  ranked: number;
  returned: number;
  /** Which pipeline ran and the numbers it read (MESITA-2909). */
  surface: AreaSurface;
  halfKm: number | null;
  /** The Map's cut; null on the Catalog, which returns the whole list. */
  placesShown: number | null;
  /** The Catalog's page size; null on the Map. */
  pageSize: number | null;
  /** Places returned in ad slots (MESITA-4454). */
  ads: number;
};

export function roundedKm(location: AreaLocation, lat: unknown, lng: unknown): number | null {
  if (location.kind !== "point") return null;
  const km = haversineKm(location.anchor.lat, location.anchor.lng, finiteOrNull(lat), finiteOrNull(lng));
  return Number.isFinite(km) ? Math.round(km * 10) / 10 : null;
}
