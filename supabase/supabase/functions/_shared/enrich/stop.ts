// A failed run is not a profile write. Render sends this before the task
// exits so a place does not stay enriching. The row changes only while it
// is still generating: a finished write that already landed ready is left
// alone. It goes back to ready, enriched or not: since MESITA-6926 Create
// writes a door profile before the first build, so a never-built place still
// has a profile to show, and a place still building is published.
//
// `closed: true` is the liveness halt (MESITA-2420): Google called the
// listing permanently closed, so the task stopped at Details. The write
// records that on business_state and stamps Details failed with the reason.

export type EnrichmentStop =
  | { kind: "stop"; placeId: string; closed?: true }
  | { kind: "not-stop" }
  | { kind: "invalid"; error: string };

export function enrichmentStop(body: unknown): EnrichmentStop {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { kind: "not-stop" };
  }
  const raw = body as { placeId?: unknown; stop?: unknown; patch?: unknown; closed?: unknown };
  if (raw.stop !== true) return { kind: "not-stop" };
  if ("patch" in raw) return { kind: "invalid", error: "a stop does not carry a profile" };
  const placeId = typeof raw.placeId === "string" ? raw.placeId.trim() : "";
  if (!placeId) return { kind: "invalid", error: "placeId is required" };
  return raw.closed === true ? { kind: "stop", placeId, closed: true } : { kind: "stop", placeId };
}

/** The liveness fact a closed stop records. */
export function closedListingPatch(now: string): {
  business_state: "CLOSED_PERMANENTLY";
  business_state_at: string;
} {
  return { business_state: "CLOSED_PERMANENTLY", business_state_at: now };
}

/** null means the row is no longer enriching, so the stop writes nothing. */
export function contentStateAfterStop(row: {
  content_state: string | null;
  enriched_at: string | null;
}): "ready" | null {
  if (row.content_state !== "generating") return null;
  return "ready";
}
