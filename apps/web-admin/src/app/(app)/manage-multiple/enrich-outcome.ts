// What one Deep Enrich start means for each place it carried (MESITA-3942).
// The EF answers `skipped` for places with an owner and places a run already
// holds; those were NOT started, so they must never read as started. When no
// place in the chunk could start, the EF refuses the whole chunk with 409
// `blocked` ("owned" or "enriching"): every place in it reads skipped too,
// never failed (MESITA-6008).

export type EnrichOutcome =
  | { ok: true; data: "started" | "skipped" }
  | { ok: false; error: string };

export type EnrichBlocked = "owned" | "enriching";

export type EnrichStart =
  | { ok: true; data: { skipped: string[] } }
  | { ok: false; error: string; blocked?: EnrichBlocked };

/** One result per place in the chunk, keyed by the Mesita place id. */
export function enrichOutcomes(
  chunk: string[],
  r: EnrichStart,
): Array<readonly [string, EnrichOutcome]> {
  if (!r.ok) {
    if (r.blocked) return chunk.map((id) => [id, { ok: true, data: "skipped" }] as const);
    return chunk.map((id) => [id, { ok: false, error: r.error }] as const);
  }
  const skipped = new Set(r.data.skipped);
  return chunk.map(
    (id) => [id, { ok: true, data: skipped.has(id) ? "skipped" : "started" }] as const,
  );
}

/** The 409 `blocked` reason off an EF failure body, or undefined. */
export function readEnrichBlocked(body: unknown): EnrichBlocked | undefined {
  if (!body || typeof body !== "object") return undefined;
  const blocked = (body as { blocked?: unknown }).blocked;
  return blocked === "owned" || blocked === "enriching" ? blocked : undefined;
}
