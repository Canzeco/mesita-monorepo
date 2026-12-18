// A place as Multiple and Single Place list it (split from actions.ts,
// MESITA-7206): the row admin-places-search ships, and its defensive read.
// actions.ts re-exports the types; a "use server" file exports only async
// functions, so the read lives here.

import { enrichmentView } from "@/lib/place-enriched";
import { type ReviewFoundFlags, reviewFoundFlags } from "@/lib/review-found";
import type { PlaceStatesFacts } from "./place-state-cells";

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
  // ── The state facts (labels: Building · Pulsing · Rebuilding · Built ·
  //    Disabled · Stripe). All derived (or
  //    projected) in admin-places-search, except Enriching which is
  //    content_state generating (MESITA-453 whole-pipeline). Disabled is
  //    `!listed`: the operator's off switch.
  /** Google Place ID spine — what every Multiple Places write goes by. */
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
  /** Premier: the paid tier, 0 · 1 · 2 = Off · Premier · Max (Max only for
   *  old Max days). Null when the payload does not
   *  carry it. */
  boost_tier?: number | null;
  /** Reservations (docs/places/place-states.md): the guest Reserve CTA's switch; null = not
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
  /** Closed (docs/closure/closure.md): when staff stamped the place closed;
   *  null while it is not. Undefined when the payload does not carry it. */
  closed_at?: string | null;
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
export type RawPlaceHit = Pick<PlaceHit, "id" | "name"> & Partial<Omit<PlaceHit, "id" | "name">>;

export function normalizePlaceHit(raw: RawPlaceHit): PlaceHit {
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
    closed_at: raw.closed_at === undefined ? undefined : typeof raw.closed_at === "string" ? raw.closed_at : null,
    // The eight-step ladder's high-water, 0-8, as the EF counts it. Absent
    // reads 0 (never started), never a guessed rung.
    enrich_crenup: raw.enrich_crenup ?? 0,
    // Same posture: absent stays absent so the strip knows to fall back to
    // the high-water, rather than a fabricated empty map reading as "nothing
    // has run yet".
    enrich_functions: raw.enrich_functions ?? null,
  };
}
