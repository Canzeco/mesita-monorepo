// Where an Edge Function's time goes (MESITA-5466). One `[timing]` line per
// call in function_logs: stage durations in ms and the place id, nothing about
// the caller (no user id, no email). Stages that overlap (waves read in
// parallel) are each measured from the call's start, so they do not add up.

export type Timer = {
  /** Records `stage` as the ms since the timer started. */
  mark(stage: string): void;
  /** Writes the line, with `total`. Call once, on the way out. */
  log(placeId: string | null): void;
};

export function startTimer(fn: string, now: () => number = () => performance.now()): Timer {
  const start = now();
  const stages: Record<string, number> = {};
  return {
    mark(stage) {
      stages[stage] = Math.round(now() - start);
    },
    log(placeId) {
      stages.total = Math.round(now() - start);
      console.log(`[timing] ${JSON.stringify({ fn, place_id: placeId, ...stages })}`);
    },
  };
}
