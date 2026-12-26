// The id checks the doors share: isUuid for a Mesita id, parseGooglePlaceId for
// a Google place id from a request body.

// isUuid lives in core/input.ts (core may not import this folder); it is
// re-exported here so the doors that import it from this file do not move.
export { isUuid } from "../core/input.ts";

/** The longest Google place id any add door takes. */
const GOOGLE_PLACE_ID_MAX = 300;

/** A Google place id from a request body: trimmed, 1..GOOGLE_PLACE_ID_MAX
 *  characters, else null. The one rule every add door shares. */
export function parseGooglePlaceId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const id = v.trim();
  return id.length > 0 && id.length <= GOOGLE_PLACE_ID_MAX ? id : null;
}
