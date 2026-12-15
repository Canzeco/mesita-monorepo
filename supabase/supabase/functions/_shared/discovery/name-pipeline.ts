// THE NAME PIPELINE (MESITA-2327): resolve a place by its name. Sources:
// Google Autocomplete · Google Text Search — GOOGLE'S NAME IS CANONICAL
// (Pato, MESITA-2896: "Kill Mesita Name from everywhere. Now we are only using
// Google Name which is canonic. If the Text Search API nor the Autocomplete
// API does shit, then the place is not visible"): there is no name-embedding
// lane and no `mesita` mode. A Google hit
// Mesita holds (same google_place_id) is stamped as the Mesita place and
// carries its Mesita card; a place neither Google API returns is not found.
//
// TWO NAME PIPELINES SHARE THIS MODULE (MESITA-2922), one entry each:
// `runConsumerNamePipeline` (consumer Search, consumer-places-suggest)
// and `runAdminNamePipeline` (admin Manage Single Place,
// admin-places-suggest, mode deep). The Google fetchers, gate and stamp
// (name-pipeline-google.ts) and the merge below are one code path for both.
//
// Fast: Google Autocomplete only. Cap min(googleCount, count) — the two
// Fast numbers are the same list; they stay locked.
// Map Filters never cut this list. Autocomplete and Text Search never
// take a country code — both stay Any (guest pin may still bias).
// Deep: two independent queries, each capped, then concat. Overlaps drop;
// earlier query keeps the slot. Order:
//   1. Google Autocomplete (autoCount)
//   2. Google Text Search (googleCount)
// Never Nearby Search. Guest pin biases Autocomplete / Text.
// Discovery > General runs LAST on both modes: whatever a Google query
// returned, and whatever Mesita row it resolved to, has to clear Active
// (discovery-general-gate.ts) -- on-Mesita rows too: an operator who switched
// Active off meant it. No reviews floor (MESITA-2721: `map.googleMinReviews`
// is retired).
// Word answers with TWO entities (MESITA-1403): Places are places,
// Locations are regions/cities. Autocomplete returns both in one call;
// classification reads `types` off rows the response already carries —
// never a Details call while typing. Locations skip the place gates and
// Mesita resolution whole, and only the consumer caller opts into them
// (the matrix: Locations ride Word alone). Coordinates come later, on
// selection, through the anchor read (one Details call per PICK).
// ANY GOOGLE ENTITY IS A DESTINATION (MESITA-2778): on the consumer bar a
// Google establishment that is not one of Mesita's place types (a school,
// an office, a park) is a Location too, never a drop: the guest searches
// "my school" to find places near it. Only the type gate turns a row into
// a Location; a food place under the rating or review floors still drops.
//
// Split (MESITA-7037): this entry keeps the callers' shapes, the request
// flow and the wire. The lane row and its pure list rules are
// name-lane.ts; the mode, input and origin checks name-request.ts; the
// fast and deep Google searches name-search.ts; the Chat Agent's lookup
// name-chat-lookup.ts.

import { json } from "../core/http.ts";
import { adminClient, type EFEnv } from "../core/auth.ts";
import { readGooglePlacesKey } from "../integrations/google/google-places.ts";
import { type DiscoveryConfig, loadDiscoveryConfig } from "./discovery-config.ts";
import type { NameConfig } from "./discovery-name-config.ts";
import { MesitaLookupError, premierTier } from "./name-pipeline-google.ts";
import { demoteGoogleUnderFloor, type LaneItem } from "./name-lane.ts";
import {
  MAX_INPUT_CHARS,
  originOf,
  resolveMode,
  SESSION_TOKEN_RE,
  type SuggestPlacesMode,
  unknownModeResponse,
} from "./name-request.ts";
import { runDeepSearch, runFastSearch } from "./name-search.ts";

type NamePipelineArgs = {
  input?: string;
  sessionToken?: string;
  lat?: number | null;
  lng?: number | null;
  /** Default fast — pickers and older clients stay Autocomplete. */
  mode?: SuggestPlacesMode | string | null;
};

/** What separates the two Name pipelines; everything else is shared. */
type NamePipelineShape = {
  /** `admin` in the search-lane log line. */
  admin: boolean;
  /** The Name caps this pipeline runs with. */
  name: (cfg: DiscoveryConfig) => NameConfig;
  /**
   * Locations ride Word alone (the matrix, MESITA-1402): only the consumer
   * pipeline opts in. Off, Location rows drop BEFORE the stamp, so a place
   * picker never pays a Details call for a city it would discard.
   */
  locations: (cfg: DiscoveryConfig) => boolean;
  /** The guest bar's popularity order (MESITA-2724); Admin keeps Google's. */
  demoteUnderFloor: boolean;
};

/**
 * Consumer Name: the guest searchbar. The operator can switch Locations off
 * for it on Discovery › Word (MESITA-2319); Google-only places under the
 * popularity floor sort last.
 */
export function runConsumerNamePipeline(
  env: EFEnv,
  args: NamePipelineArgs,
): Promise<Response> {
  return runNamePipeline(env, "consumer-places-suggest", args, {
    admin: false,
    name: (cfg) => cfg.name,
    locations: (cfg) => cfg.name.locations,
    demoteUnderFloor: true,
  });
}

/**
 * Admin Name: Single Place › Find. Word by Admin swaps in its own caps
 * (MESITA-2322): Autocomplete rows for `fast` (Text Search is the Find
 * page's own call). Places only, Google's own order.
 */
export function runAdminNamePipeline(
  env: EFEnv,
  args: NamePipelineArgs,
): Promise<Response> {
  return runNamePipeline(env, "admin-places-suggest", args, ADMIN_NAME_SHAPE);
}

/** Admin's Name caps: Autocomplete rows for `fast`, places only, Google's order. */
const ADMIN_NAME_SHAPE: NamePipelineShape = {
  admin: true,
  name: (cfg) => ({
    ...cfg.name,
    fast: {
      ...cfg.name.fast,
      count: cfg.name.admin.autoCount,
      googleCount: cfg.name.admin.autoCount,
    },
  }),
  locations: () => false,
  demoteUnderFloor: false,
};

/**
 * Business Name: Business › Places and Claim your place (MESITA-3112).
 * Admin's caps and order (Discovery shows one "Admin & Business Name
 * Pipeline" box), places only; returns rows, since the claim screen joins
 * each Mesita row to the caller's own state on it. It runs Deep, so the box
 * binds both of Deep's queries (MESITA-3135; before, Deep kept the guest
 * bar's caps): Autocomplete `admin.autoCount`, Text Search `admin.textCount`.
 */
const BUSINESS_NAME_SHAPE: NamePipelineShape = {
  ...ADMIN_NAME_SHAPE,
  name: (cfg) => ({
    ...ADMIN_NAME_SHAPE.name(cfg),
    deep: { autoCount: cfg.name.admin.autoCount, googleCount: cfg.name.admin.textCount },
  }),
};

export function businessNameItems(
  env: EFEnv,
  args: NamePipelineArgs,
): ReturnType<typeof nameLaneItems> {
  return nameLaneItems(env, "business-place-find", args, BUSINESS_NAME_SHAPE);
}

async function runNamePipeline(
  env: EFEnv,
  callerName: string,
  args: NamePipelineArgs,
  shape: NamePipelineShape,
): Promise<Response> {
  const res = await nameLaneItems(env, callerName, args, shape);
  if (!res.ok) return res.response;
  // Under two characters the bar answered a bare empty list (unchanged).
  if (res.tooShort) return json({ ok: true, predictions: [] });
  return json({
    ok: true,
    predictions: res.items.map(toWire),
    caller: callerName,
    mode: res.mode,
    // Word's idle seconds: the consumer bar waits this long before it
    // searches (MESITA-2322). A client cannot read app_config.
    idleSec: res.idleSec,
  });
}

/**
 * The Name pipeline's rows before the wire (MESITA-3112): the same search,
 * caps, gates and order `runNamePipeline` answers with, as `LaneItem`s, for a
 * caller that maps rows itself (Business › Claim). Refusals and Google
 * failures come back as the Response the bar would have answered.
 */
async function nameLaneItems(
  env: EFEnv,
  callerName: string,
  args: NamePipelineArgs,
  shape: NamePipelineShape,
): Promise<
  | { ok: true; items: LaneItem[]; mode: SuggestPlacesMode; idleSec: number; tooShort?: true }
  | { ok: false; response: Response }
> {
  const fail = (response: Response) => ({ ok: false as const, response });
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return fail(keyRes.response);
  const apiKey = keyRes.key;

  const mode = resolveMode(args.mode);
  if (mode === null) return fail(unknownModeResponse(args.mode));
  // Cut at MAX_INPUT_CHARS: a paste is searched by its first words.
  const input = (args.input ?? "").toString().trim().slice(0, MAX_INPUT_CHARS).trim();
  const sessionToken = (args.sessionToken ?? "").toString();
  if (input.length < 2) {
    return { ok: true, items: [], mode, idleSec: 0, tooShort: true };
  }
  if (!sessionToken) return fail(json({ ok: false, error: "Missing sessionToken" }, 400));
  // The token is a client-minted UUID (Google bills a session by it): any
  // other shape never reaches Google (MESITA-6175).
  if (!SESSION_TOKEN_RE.test(sessionToken)) {
    return fail(json({ ok: false, code: "bad_session_token", error: "Invalid sessionToken" }, 400));
  }

  const admin = adminClient(env);
  const origin = originOf(args.lat, args.lng);
  const cfg = await loadDiscoveryConfig(admin);
  const locations = shape.locations(cfg);
  const name = shape.name(cfg);

  let predictions: Awaited<ReturnType<typeof runDeepSearch>>;
  try {
      predictions = mode === "deep"
      ? await runDeepSearch(
        admin,
        apiKey,
        cfg.map,
        name,
        cfg.general,
        input,
        sessionToken,
        origin,
        locations,
      )
      : await runFastSearch(
        admin,
        apiKey,
        cfg.map,
        name,
        cfg.general,
        input,
        sessionToken,
        origin,
        locations,
      );
  } catch (err) {
    if (!(err instanceof MesitaLookupError)) throw err;
    return fail(json({
      ok: false,
      code: "mesita_lookup_failed",
      error: "Search is unavailable right now. Try again.",
    }, 502));
  }

  // Every Google failure is a 502, rate limits included: one rule, the same
  // as reverse-geocode, and a 429 would invite automatic retries from proxies
  // and SDKs. Fast mode answers the error rather than a partial list. Deep
  // answers it only when every Google query it ran failed; one failed query
  // keeps the other's list (MESITA-2855, MESITA-2894).
  if ("errorEnvelope" in predictions) {
    return fail(json(predictions.errorEnvelope, 502));
  }

  // THE GUEST BAR'S POPULARITY ORDER (MESITA-2724): after the caps and the
  // Deep merge, Google-only places under the Name box's Minimum Popularity
  // (MESITA-3086) sort after the rest. Nothing is removed (a guest typing an
  // exact name must still find it); Home, the Map and Chat never read this
  // floor. Admin Find and Word keep Google's own order.
  const ordered = shape.demoteUnderFloor
    ? demoteGoogleUnderFloor(predictions, cfg.name.popularityFloor, cfg.params.popularity.root)
    : { items: predictions, demoted: 0, unknown: 0 };
  console.info(JSON.stringify({
    fn: "search-lane",
    caller: callerName,
    mode,
    admin: shape.admin,
    popularityFloor: cfg.name.popularityFloor,
    popularityDemoted: ordered.demoted,
    popularityUnknown: ordered.unknown,
  }));

  return { ok: true, items: ordered.items, mode, idleSec: cfg.name.idleSec };
}

export function toWire(item: LaneItem) {
  return {
    placeId: item.placeId,
    mainText: item.mainText,
    secondaryText: item.secondaryText,
    state: item.state,
    enriched: item.enriched === true,
    // Premier's tier, 0..3 (MESITA-2925); 0 for a Google-only row.
    boost_tier: premierTier(item.premierTier),
    // `kind` rides Location rows only — absent reads "place", and the
    // Places path stays byte-identical for a place query.
    ...(item.kind === "location"
      ? {
        kind: "location" as const,
        ...(item.locationType ? { locationType: item.locationType } : {}),
      }
      : {}),
    ...(item.mesitaId ? { mesitaId: item.mesitaId } : {}),
    ...(item.mesitaSlug ? { mesitaSlug: item.mesitaSlug } : {}),
    ...(item.lat != null ? { lat: item.lat } : {}),
    ...(item.lng != null ? { lng: item.lng } : {}),
    // A Mesita row sends its own catalog card, never the Google card a
    // resolved hit still holds; a Google-only row sends Google's.
    ...(item.mesitaId
      ? (item.mesitaCard ? { card: item.mesitaCard } : {})
      : (item.card ? { card: item.card } : {})),
  };
}
// businessStatus / reviewCount are deliberately NOT on the wire. They are
// gate inputs, and `business_state` stays an operator fact (place-columns.ts
// keeps it out of the public payload for the same reason).
