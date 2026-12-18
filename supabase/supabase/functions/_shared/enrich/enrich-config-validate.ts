/** Validators for the `enricher` config section (int ranges + image-funnel lock). */

export function intInRange(v: unknown, min: number, max: number): number | null {
  if (typeof v !== "number" || !Number.isInteger(v)) return null;
  if (v < min || v > max) return null;
  return v;
}

/**
 * Image-funnel per-source lock: analyze ≤ what each source collects · save ≤ analyzed total. Returns an error string when a bound is violated.
 */
export function funnelLockError(
  googleKeep: number,
  igDepth: number,
  googleAnalyze: number,
  igAnalyze: number,
  save: number,
): string | null {
  if (googleAnalyze > googleKeep) {
    return `Google analyze (${googleAnalyze}) can't exceed Google images kept (${googleKeep}).`;
  }
  if (igAnalyze > igDepth) {
    return `Instagram analyze (${igAnalyze}) can't exceed the download depth (${igDepth}).`;
  }
  if (save > googleAnalyze + igAnalyze) {
    return `Image selection (${save}) can't exceed the analysis total (${googleAnalyze + igAnalyze}).`;
  }
  return null;
}
