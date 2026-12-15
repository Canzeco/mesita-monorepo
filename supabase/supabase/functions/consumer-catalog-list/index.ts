// Supabase Edge Function — consumer-catalog-list (product caller)
//
// THE CATALOG PIPELINE (Home's Places; split from Area by MESITA-2909,
// `_shared/discovery/catalog-pool.ts`). Every ready Mesita place (the family row's
// families pushed into the read) is gated, scored and ranked in SQL in one
// statement, no row cap (MESITA-3059), and only the first page of that
// ranked list keeps its cards (MESITA-3044). Ties break on distance then id.
//
// RANK ONCE, FILL BY ID (MESITA-3057): a rank answers `order`, every ranked
// id, with the first page's cards; Home then sends `fill`, up to
// `CATALOG_PAGE_SIZE_MAX` of those ids, and gets only their cards, read
// through the same gates and scored from the point it sends (the rank's).
// Nothing is ranked again on scroll. Any request without `fill` is a rank.
// Every log line names its `mode` (fill | rank). Nothing here calls Google.
//
// DISCOVERY RANKING v2 (MESITA-4454): one formula, two lanes, three modes.
//   Score     = Proximity × ((1 − w) × stars × reviews + w × growth) ^ GoogleExp
//               × premierFactor ^ PremierExp
//   Proximity = 1 ÷ (1 + (distance ÷ HalfDistance) ^ DistanceExp); no point = 1
//   premierFactor = 1 with no plan, the Premier multiplier for Premier
//   (Admin › Discovery › Feeds, default 2; old Max days the larger of 3 and
//   it; premierFactorOf, MESITA-6694). The Inorganic lane ranks every place;
//   only its Premier ids are `adIds`.
// The numbers are the mode's recipe rows (`params.recipes`). SQL
// (`catalog_rank_lanes`) ranks the Organic lane (every place; the n-th of a
// kind × `params.variety.repeat`^(n − 1), off on Nearby) and the Inorganic
// lane (every place since MESITA-5150; no ad floor since MESITA-5029). FEEDS AND LANES (MESITA-5162): Home
// Nearby is Nearby + Premier, Home Popular is Popular + Premier, either
// inside the guest's families (discovery-feeds.ts; Home Family is gone,
// MESITA-5181).
// One SQL rank per organic lane, each ranking Premier too. Each
// lane gives its `batch` per weave; a weave interleaves the lanes and puts
// one ad after every `params.mix.adEvery` organic places (0 = no ads; a
// place appears once), weaves repeating until the lanes run out. The first
// weave is the page. EVERY weave is shuffled by the mode's
// `params.mix.temperature` with the guest's seed, keyed per place, ad slots
// fixed; the first-screen pool puts places this guest has not been shown
// first (MESITA-5170, `shuffleWeaves`). The server stores no order: a reload
// is a new seed. A place with 0 reviews or no stars ranks last.
// UNREAD HERE: `params.proximity`, `params.popularity.starsPower` and
// `params.shuffle.temperature` (no reader anywhere; MESITA-6531 stripped
// them from the stored row, and an Admin save writes them back at their
// defaults). `params.popularity.root` is live, but only the
// Name floor reads it (name-pipeline.ts passes it to name-lane.ts
// `demoteGoogleUnderFloor`); this
// rank does not.
//
// Request: POST { lat?, lng?, familyKeys?, rankMode?, shuffleSeed?,
//   seedLat?, seedLng?, seen?, seenV?, fill?, adIds?, laneOf?, radiusKm? }
//   (any request without `fill` is a rank)
//   rankMode     "nearby" | "popular" | "city"; absent or null → popular, with or without
//                familyKeys. Anything else ("family" too, MESITA-5181: old
//                phone builds fail loudly) = 400 `rank_mode_invalid`
//                before any read. Any rank (no `fill`) with no point = 400
//                `location_required` (MESITA-4542).
//   shuffleSeed  integer 0…2^32 − 1 (one per page load and mode); absent
//                draws one, echoed as `seed`. Anything else = 400
//                `shuffle_seed_invalid`.
//   seedLat/Lng  the point the seed was made at (sent until the guest moves
//                300 m): when a valid pair, it is the point that ranks.
//   seen         up to 40 place ids. With `seenV: 2` (MESITA-5170): ids this
//                guest has been shown at least once; they go after unseen
//                places in the first-screen pool. Without it (older builds):
//                ids shown 3+ times, sunk to the end of the first page.
//   lat/lng      a POINT; required for a rank (MESITA-4542). A fill without
//                one scores with Proximity 1.
//   familyKeys   the family row's families (MESITA-2438); absent = every one.
//   fill         1..100 Mesita ids (uuids, duplicates collapsed): their cards
//                only, in that order; anything else = 400 `fill_invalid`.
//   adIds        with `fill`: the rank's `adIds` (uuids); a bad `adIds` or
//                `laneOf` is 400 `fill_invalid` too; those cards score
//                with the mode's Inorganic row and carry `ad: true`. A fill
//                never adds or removes an ad.
//   laneOf       with `fill`: the rank's `laneOf` for those ids; each card
//                scores with its organic lane's row and carries `lane`.
//   radiusKm     with rankMode "city" (MESITA-6912): the city's circle, 1…100
//                km, else 400 `city_radius_invalid` (a rank only; a city fill
//                is not checked). A city rank is the Map's
//                (`map_rank_lanes` over the circle, the Map and City lanes,
//                no shuffle, no distance on the cards); a city fill scores
//                with those lanes. Not read as a circle by Nearby and Popular,
//                but `decideNearby` still checks it: a radiusKm ≤ 0 or not a
//                number makes lat/lng invalid (then `location_required`).
//   bounds, google, unified, prefer, minReviews: ignored.
// Rank response: { ok, location: { kind } (a city: { kind: "city", radiusKm }),
//   rankMode, pageSize, total, order, adIds, lanes: true, laneOf, weaves,
//   preShuffle, seed, updatedAt, showScores, places: [... { area, ad? }],
//   summary }.
//   order       every ranked id, each weave shuffled (ad slots fixed)
//   adIds       ids sitting in ad slots, across the whole order
//   laneOf      id → the recipe row it was woven from (MESITA-4517); a fill
//               sends its ids' entries back so each card scores by its lane
//   weaves      each weave's length; pageSize is the first
//   preShuffle  id → its 1-based merged rank before the shuffle (first page);
//               {} when `showScores` is off
//   seed        the shuffle's seed (sent or drawn)
//   updatedAt   the config row's updated_at: a change drops cached orders
//   showScores  `general.showScores` (MESITA-4757): Home draws the temporary
//               score overlay on the photos only when true
//   ad          true on a place in an ad slot (its seal is blue); else absent
// Fill response: { ok, rankMode, places: [... { area, ad? }], summary:
//   { asked, returned, chunks, ads } }.
// Errors: 400 { ok: false, code, error, got?, requestId } for
//   rank_mode_invalid · city_radius_invalid · location_required ·
//   shuffle_seed_invalid · fill_invalid (`n`, not `got`); 502 { ok: false, code: "catalog_read_failed", error, pass,
//   page | chunk, requestId } (pass 1 is the SQL rank, pass 2 a card chunk;
//   the PostgREST message is logged, never sent). Read-only, safe to retry.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { classifyCaller } from "../_shared/core/auth.ts";
import { decideNearby } from "../_shared/core/geo.ts";
import {
  readCatalogMode,
  readCityRadiusKm,
  readSeedPoint,
  readShuffleSeed,
} from "../_shared/discovery/catalog-request.ts";
import { readGuestFamilyKeys } from "../_shared/places/place-taxonomy.ts";
import { type CatalogBody, catalogRefusal, listCatalog } from "../_shared/discovery/catalog-list.ts";

// Open to everyone (MESITA-4208): the page shows the place's offers to a
// signed-out visitor too, and no sign-in is ever required or refused. The
// one thing a session changes is Home's likes bar (MESITA-6214): a signed-in
// viewer's id goes to `place_recent_likers`, which drops a liker the viewer
// blocked or who blocked them (MESITA-6190). The stored per-place preview is
// the same for everyone; that filter runs on every read, never into it. A
// broken or expired session reads as signed out, as it always did here.
serveJson("consumer-catalog-list", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<CatalogBody>(req, {});
  const requestId = crypto.randomUUID();
  const fill = Array.isArray(body.fill) ? body.fill : null;
  const mode = fill !== null ? "fill" : "rank";
  const families = readGuestFamilyKeys(body.familyKeys).filter((f) => f !== "undefined");
  const refuse = catalogRefusal(requestId, mode);

  // Every refusal comes before any read (DX-c, L-4).
  const asked = readCatalogMode(body.rankMode);
  if (!asked.ok) {
    return refuse("rank_mode_invalid", "rankMode is nearby, popular or city", { got: asked.got });
  }
  const rankMode = asked.rankMode;
  // A CITY IS A CIRCLE (MESITA-6912): a city rank names its radius.
  let cityRadiusKm: number | null = null;
  if (rankMode === "city" && fill === null) {
    const r = readCityRadiusKm(body.radiusKm);
    if (!r.ok) return refuse("city_radius_invalid", "a city rank sends radiusKm from 1 to 100", { got: r.got });
    cityRadiusKm = r.km;
  }
  const seeded = readShuffleSeed(body.shuffleSeed);
  if (!seeded.ok) {
    return refuse("shuffle_seed_invalid", "shuffleSeed is an integer from 0 to 4294967295", { got: seeded.got });
  }
  // The seed's point ranks while the guest stays near it (M-a); else the
  // request's own point.
  const nearby = decideNearby(body as Record<string, unknown>);
  const center = readSeedPoint(body as Record<string, unknown>) ??
    (nearby.mode === "ok" ? { lat: nearby.lat, lng: nearby.lng } : null);
  // EVERY RANK NEEDS A POINT (Pato, 2026-11-21, MESITA-4542: "you must
  // have location"): Home shows the location chooser instead of asking.
  // A product rule, not a data limit. Fills carry the rank's point and are
  // never refused here.
  if (fill === null && center === null) {
    return refuse("location_required", "send lat/lng: every rank needs a point");
  }

  const who = await classifyCaller(req, ctx.env);
  const viewerId = who.ok ? who.user?.id ?? null : null;

  return await listCatalog({ admin }, {
    body,
    requestId,
    fill,
    mode,
    families,
    rankMode,
    seeded,
    center,
    viewerId,
    cityRadiusKm,
  });
});
