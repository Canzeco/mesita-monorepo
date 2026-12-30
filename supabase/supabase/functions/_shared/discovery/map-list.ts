// consumer-places-list's Map pool (MESITA-5448): after the index's
// refusals — the config read, the ring, the ranked pins, the vouchers and the
// reply. The places read goes through the service role, guest-visible places
// only (MESITA-6247).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { clampIntRange, json } from "../core/http.ts";
import type { NearbyDecision } from "../core/geo.ts";
import { PLACE_CARD_COLUMNS } from "../places/place-columns.ts";
import type { FamilyKey } from "../places/place-taxonomy.ts";
import { withVouchersUpTo } from "../business/payments-list-row.ts";
import { CAPABILITIES } from "../core/capabilities.ts";
import { loadDiscoveryConfig } from "./discovery-config.ts";
import { NO_SCREEN_RADIUS_KM } from "./discovery-map-config.ts";
import { CatalogReadError, type PoolBuilder } from "./area-read.ts";
import type { PoolRow } from "./area-pool-shape.ts";
import { screenRadiusKm, selectMapPool } from "./area-pipeline.ts";
import { readMapKind, readPartnerIds } from "./map-kind.ts";
import {
  stripInternal,
  type PlaceProfileRow,
} from "./place-pool-shape.ts";
import { readPlaces } from "../places/place-read.ts";
import { readRecentLikers, withLikes } from "../social/place-likers.ts";

const MAX_LIMIT = 200;

/** A pool place's `area` breakdown as the wire may carry it (MESITA-6175):
 *  whole with Show Scores on; with it off only the two fields the Home chips
 *  read (`familyKeys`, `source`), none of the score numbers. */
export function areaForWire<A extends { familyKeys?: unknown; source?: unknown }>(
  area: A | undefined,
  showScores: boolean,
): A | { familyKeys: A["familyKeys"]; source: A["source"] } | undefined {
  if (showScores || !area) return area;
  return { familyKeys: area.familyKeys, source: area.source };
}

/** Same wire shaping as consumer-catalog-list (MESITA-2736, MESITA-2740). */
function wireMapPlace(row: PlaceProfileRow): PoolRow {
  const out = stripInternal(row);
  return {
    ...out,
    id: row.id,
    photos: Array.isArray(out.photos) ? out.photos : [],
  } as PoolRow;
}

export type ListBody = {
  limit?: number;
  nearby?: boolean;
  google?: boolean;
  /** Ignored: the guest never picks a source. */
  placesScope?: unknown;
  /** Ignored (the pre-2026-09-05 ordinal of the same). */
  searchPower?: number;
  familyKeys?: unknown;
  /** The Guide's quick filter: `premier`, `partner` or `other` (MESITA-8161). */
  kind?: unknown;
  /** Ignored: there is no reviews minimum. */
  minReviews?: unknown;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  /** The visible map, `{ low, high }` (MESITA-2499). */
  bounds?: unknown;
  /** Ignored: the mode is the server's. */
  prefer?: unknown;
};

/** One place's score, for the debug readout (MESITA-2504): `score`, not
 *  `area` — the Feed's `area` is the whole breakdown. */
type WireScore = {
  proximity: number | null;
  popularity: number | null;
  final: number;
  /** The factor `final` carries: the Premier factor, ×2 · ×3, else 1
   *  (MESITA-2925; the key predates Premier). */
  selectedFactor: number;
  /** Km from the cross (MESITA-2830); it screens, never scores. */
  distanceKm: number | null;
  /** premierFactor ^ PremierExp, the scored plan value (MESITA-4454). */
  premierBoost: number;
};

type CardRow = {
  id: string;
  google_place_id?: string | null;
  name?: string | null;
  google_name?: string | null;
  category?: string | null;
  content_state?: string | null;
  enriched_at?: string | null;
  lat?: number | null;
  lng?: number | null;
  distance_km?: number | null;
  google_stars_overall?: number | null;
  google_review_count?: number | null;
};

/** web Search's Map answer, once the request is a POST with `google: true`
 *  and a centre. `admin` is the door's service-role client. */
export async function listMapPlaces(
  ctx: { admin: SupabaseClient },
  input: {
    body: ListBody;
    nearbyDecision: Extract<NearbyDecision, { mode: "ok" }>;
    guestSupers: FamilyKey[];
    /** The signed-in member, or null: only a member is sent likes. */
    viewerId: string | null;
  },
): Promise<Response> {
  const { admin } = ctx;
  const { body, nearbyDecision, guestSupers, viewerId } = input;

  const cfg = await loadDiscoveryConfig(admin);
  const center = { lat: nearbyDecision.lat, lng: nearbyDecision.lng };
  // The screen radius, or the fixed fallback when there is no screen to read.
  const screenKm = screenRadiusKm(body.bounds, center);
  const radiusKm = screenKm ?? NO_SCREEN_RADIUS_KM;
  const requestId = crypto.randomUUID();
  const kind = readMapKind(body.kind);
  // Popularity × the Premier factor; the radius only gates (MESITA-2909).
  // Every ready place in the box is ranked in SQL (map_rank_lanes,
  // MESITA-6206), then only the kept cards are read (MESITA-2950).
  let area: Awaited<ReturnType<typeof selectMapPool<PoolRow>>>;
  try {
    area = await selectMapPool<PoolRow>({
      // The cards embed EF-only tables (MESITA-6247): the service role, guest-visible places only.
      read: (columns) => readPlaces(admin, columns, { guestVisible: true }) as unknown as PoolBuilder,
      rankMap: (args) => admin.rpc("map_rank_lanes", args),
      cfg,
      center,
      radiusKm,
      families: guestSupers,
      cardColumns: PLACE_CARD_COLUMNS,
      wire: (rows) => rows as PoolRow[],
      growthBases: (args) => admin.rpc("discovery_growth_bases", args),
      only: kind ? { kind, partners: kind === "premier" ? new Set() : await readPartnerIds(admin) } : null,
    });
  } catch (err) {
    if (!(err instanceof CatalogReadError)) throw err;
    const at = err.pass === 1 ? { page: err.at } : { chunk: err.at };
    console.error(JSON.stringify({
      fn: "consumer-places-list",
      event: "read_failed",
      requestId,
      pass: err.pass,
      ...at,
      pgCode: err.pgCode,
      message: err.message,
    }));
    return json({
      ok: false,
      code: "places_read_failed",
      error: "Places read failed",
      pass: err.pass,
      ...at,
      requestId,
    }, 502);
  }
  // A caller that names its own cap keeps it.
  const places = typeof body.limit === "number"
    ? area.places.slice(0, clampIntRange(body.limit, 1, MAX_LIMIT))
    : area.places;
  // One line, because every failure mode is a WRONG SET rather than an
  // error: `missing` counts kept ids whose card did not come back.
  console.log(JSON.stringify({
    fn: "consumer-places-list",
    requestId,
    // The Map's lanes (MESITA-4454): always Popular; a family only gates
    // (MESITA-5181).
    mode: "popular",
    kind,
    radius: screenKm === null ? "fallback" : "screen",
    radiusKm,
    ...area.summary,
    returned: places.length,
    dots: area.dots.length,
  }));
  // Who likes each place, as on Home's cards (MESITA-8205), read beside the
  // vouchers, and only for a member: a visitor's answer has no `likes` key.
  const likes = viewerId
    ? readRecentLikers(admin, places.map((p) => p.id), { from: "consumer-places-list", requestId }, viewerId)
    : null;
  const withLikesFor = async (rows: Promise<CardRow[]>) => likes ? withLikes(await rows, await likes) : await rows;
  // The Search card's promo strip (MESITA-3327): `vouchers_up_to_pct` per
  // row, two batched reads for the page, as list-catalog does (MESITA-3312).
  // Every offer the place sells, whoever looks (MESITA-4292).
  // `wireMapPlace` (stripInternal) already adds `family_keys` and `enriched`.
  return json({
    ok: true,
    // For installed builds, which still read it (MESITA-8177).
    capabilities: CAPABILITIES,
    places: await withLikesFor(withVouchersUpTo(
      admin,
      places.map(({ area: a, ad, ...p }) => {
        const wired = wireMapPlace(p as PlaceProfileRow);
        return {
          ...wired,
          // An ad pin (MESITA-4454): only a place in an ad slot wears the blue seal.
          ...(ad === true ? { ad: true } : {}),
          // The breakdown rides only with Show Scores on (MESITA-6175).
          ...(cfg.general.showScores
            ? {
              score: {
                proximity: a.signals.proximity,
                popularity: a.signals.popularity,
                final: a.final,
                selectedFactor: a.selectedFactor,
                distanceKm: a.distanceKm,
                premierBoost: a.premierBoost,
              } satisfies WireScore,
            }
            : {}),
        };
      }) as CardRow[],
    )),
    // Places n+1…m of this view: where they are, nothing else (MESITA-3980).
    dots: area.dots,
    radiusKm,
    // The Map's reload throttle (MESITA-2444) plus min screen move (MESITA-2732);
    // the dead km/sec pair is not sent.
    reloadIdleSec: cfg.map.reloadIdleSec,
    reloadMinViewportPct: cfg.map.reloadMinViewportPct,
  });
}
