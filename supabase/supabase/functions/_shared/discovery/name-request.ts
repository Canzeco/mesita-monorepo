// THE NAME PIPELINE'S REQUEST CHECKS (MESITA-7037, split out of
// name-pipeline.ts): the mode, the input cap, the session token shape and
// the guest pin, read before any Google call.

import { json } from "../core/http.ts";
import { UUID_RE } from "../core/input.ts";

/**
 * `fast` Autocomplete only (pickers, older clients).
 * `deep` Autocomplete + Text Search: the Search bar (MESITA-2896). A stale
 *        `mesita` caller (the retired Mesita Name lane) resolves here.
 */
export type SuggestPlacesMode = "fast" | "deep";

export function originOf(
  lat?: number | null,
  lng?: number | null,
): { lat: number; lng: number } | null {
  if (
    typeof lat === "number" && Number.isFinite(lat) &&
    typeof lng === "number" && Number.isFinite(lng)
  ) {
    return { lat, lng };
  }
  return null;
}

/** The mode a request asked for, or null for one the lane does not know
 *  (MESITA-2894): an unknown mode is a 400 `unknown_mode`, never a silent
 *  fast search. No mode at all is fast. `mesita` was the Mesita Name lane
 *  (retired, MESITA-2896): an older client sending it gets Google's names. */
export function resolveMode(raw?: string | null): SuggestPlacesMode | null {
  if (raw == null || raw === "fast") return "fast";
  if (raw === "deep" || raw === "mesita") return "deep";
  return null;
}

/** The 400 an unknown mode answers, at both entry EFs. */
export function unknownModeResponse(raw: unknown): Response {
  return json({
    ok: false,
    code: "unknown_mode",
    error: `Unknown mode ${JSON.stringify(raw)}: use fast or deep.`,
  }, 400);
}

/** The longest search text Google sees (MESITA-6175). */
export const MAX_INPUT_CHARS = 120;
/** The client-minted session token: a uuid, any case. */
export const SESSION_TOKEN_RE = UUID_RE;
