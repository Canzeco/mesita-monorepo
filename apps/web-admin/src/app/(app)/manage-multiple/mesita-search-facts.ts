import type { PlaceHit } from "./actions";
import type { GENERAL_STATE_FACTS } from "@/lib/state-vocabulary";

// One table row, keyed by the Mesita id. Every row is a place on Mesita (the
// paste run that could miss was removed); a place with no google_place_id
// still belongs in the catalog.
export type Row = { key: string; googleId: string | null; hit: PlaceHit };

// A fact this payload cannot answer is "unknown", NEVER false.
//
// A trailing `return false` would let a fact added to GENERAL_STATE_FACTS
// compile, render "no" on every row, and say so with
// total confidence — a silent wrong answer with nothing to catch it. Owned
// (MESITA-1608) is exactly that case here: admin-places-search reads the
// `profiles` view, which carries no claim column, so this table genuinely
// does not know. It says so.
export function factOn(
  hit: PlaceHit,
  key: (typeof GENERAL_STATE_FACTS)[number]["key"],
): boolean | "unknown" {
  // A new place is hidden while its first build runs (MESITA-6926).
  if (key === "building") return hit.state === "building";
  if (key === "pulsing") {
    // Google's silence is a third state. Flattening null to false asserts the
    // business is closed, which is a claim we never read (MESITA-1239).
    if (hit.business_state == null || hit.business_state === "") return "unknown";
    return hit.business_state === "OPERATIONAL";
  }
  // Disabled is the operator's off switch: places.state is not active. A
  // deleted (archived) place is Deleted, never Disabled.
  // A building place is hidden on purpose and is not Disabled either.
  if (key === "disabled")
    return !hit.listed && hit.state !== "archived" && hit.state !== "building";
  if (key === "deleted") return hit.state === "archived";
  // An Enrich run completed — `enriched_at` set (MESITA-2154). NOT the
  // high-water reaching 8: that is the completeness meter, and a Created
  // place must never read Enriched off either it or content_state.
  if (key === "enriched") return hit.enriched;
  // Rebuilding: a live run on a place already built. The first build's run
  // reads Building above, not Rebuilding.
  if (key === "enriching") return hit.enriching && hit.state !== "building";
  return "unknown";
}

/** Closed (MESITA-7325): staff stamped the place closed on Credit Lines ›
 *  Closures. It is not Disabled (a switch) and not Pulsing off (Google's
 *  word): a closed place stays hidden until staff reopen it. A payload
 *  without the stamp reads "unknown", never "no". */
export function isClosed(hit: Pick<PlaceHit, "closed_at">): boolean | "unknown" {
  if (hit.closed_at === undefined) return "unknown";
  return hit.closed_at !== null;
}

// The Stripe filter (MESITA-3395) became a filter over every state of Core
// §10, Stripe's seven values among them: place-state-cells.ts (MESITA-3595).
