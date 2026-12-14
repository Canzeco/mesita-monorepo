import type { PlaceEnrichmentState } from "./actions";

/** True while a Rebuild is in flight (`content_state = generating`, set when
 *  the run starts; the finished write clears it). Admin only: guests never
 *  see a run (MESITA-6926). */
export function isRebuilding(state: PlaceEnrichmentState | null): boolean {
  return (state?.content_state ?? null) === "generating";
}

/** Same predicate as `_shared/places/place-state.ts::isPlaceListed`: only `active`
 *  is reachable. */
const LISTED_STATES = ["active"] as const;

export function listedFromState(state: unknown): boolean | "unknown" {
  if (typeof state !== "string" || state === "") return "unknown";
  return (LISTED_STATES as readonly string[]).includes(state);
}

