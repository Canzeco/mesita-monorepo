import { errorMessage } from "./run-log.ts";

/** Place ids in the list that this run did not finish.
 * A killed child is included: its own stop never ran.
 * A place already in `finished` is left alone. */
export function placesTheWaveDidNotFinish(
  jobs: readonly { placeId: string }[],
  finished: readonly { placeId: string }[],
): string[] {
  const done = new Set(finished.map((row) => row.placeId));
  return jobs.map((job) => job.placeId).filter((id) => !done.has(id));
}

type WavesOutcome = {
  /** Places whose task finished. */
  finished: { placeId: string }[];
  /** Places whose task threw or was killed, each with why. */
  failed: { placeId: string; why: string }[];
  /** Places never started because Firecrawl fell under the floor. */
  held: string[];
  /** Firecrawl's balance when the run stopped starting waves, else null. */
  heldAtCredits: number | null;
};

/**
 * Runs the jobs in waves of `atOnce` (MESITA-5977). One place that throws
 * fails alone: its failure is recorded on that place (`stop`, which only turns
 * a still-enriching place back, so a second stop after the child's own is a
 * no-op) and the rest of the wave and the next waves go on. Before every wave
 * after the first (the start gate read the balance for the first) Firecrawl's
 * credits are read; under `floor` no new wave starts and every place not yet
 * started is stopped. An unreadable balance does not halt a run already paid
 * for: a place whose searches Firecrawl refuses (402) fails its Links step
 * on its own.
 */
export async function runWaves<J extends { placeId: string }>(
  jobs: readonly J[],
  opts: {
    atOnce: number;
    floor: number;
    runOne: (job: J) => Promise<{ placeId: string }>;
    credits: () => Promise<number | null>;
    stop: (placeId: string) => Promise<void>;
  },
): Promise<WavesOutcome> {
  const out: WavesOutcome = { finished: [], failed: [], held: [], heldAtCredits: null };
  const size = Math.max(1, Math.floor(opts.atOnce));
  for (let i = 0; i < jobs.length; i += size) {
    if (i > 0) {
      const credits = await opts.credits();
      if (credits !== null && credits < opts.floor) {
        out.held = jobs.slice(i).map((job) => job.placeId);
        out.heldAtCredits = credits;
        await Promise.all(out.held.map((placeId) => opts.stop(placeId)));
        return out;
      }
    }
    const wave = jobs.slice(i, i + size);
    const settled = await Promise.allSettled(wave.map((job) => opts.runOne(job)));
    const stops: Promise<void>[] = [];
    settled.forEach((result, k) => {
      const placeId = wave[k].placeId;
      if (result.status === "fulfilled") {
        out.finished.push(result.value);
        return;
      }
      const why = errorMessage(result.reason);
      out.failed.push({ placeId, why });
      stops.push(opts.stop(placeId));
    });
    await Promise.all(stops);
  }
  return out;
}
