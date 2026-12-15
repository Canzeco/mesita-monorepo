import { task, type TaskContext } from "@renderinc/sdk/workflows";
import { enrichSinglePlace } from "./enrich-single.ts";
import { AT_ONCE, NO_RETRY, PLACES_TIMEOUT_SECONDS, type EnrichJob } from "./enrich.ts";
import { FIRECRAWL_FLOOR, firecrawlRemainingCredits } from "./links-firecrawl.ts";
import { runLog, thrownMessage } from "./run-log.ts";
import { placesTheWaveDidNotFinish, runWaves } from "./wave-stop.ts";
import { stopEnriching } from "./write-place.ts";

// A list of places, in waves of AT_ONCE (enrich.ts). Each place is still one write.
// One place that fails fails alone (MESITA-5977): its stop turns that place
// back and the rest of the wave and the next waves go on. Before each later
// wave Firecrawl's balance is read; under FIRECRAWL_FLOOR no new wave starts
// and the places not started are stopped. Only a throw outside a place (never
// expected) stops every place this run did not finish.
export const enrichMultiplePlaces = task(
  { name: "enrich-multiple-places", retry: NO_RETRY, timeoutSeconds: PLACES_TIMEOUT_SECONDS },
  async function enrichMultiplePlaces(ctx: TaskContext, jobs: EnrichJob[]): Promise<{ placeId: string }[]> {
    const finished: { placeId: string }[] = [];
    console.log(runLog("start", `${jobs.length} places`));
    try {
      const out = await runWaves(jobs, {
        atOnce: AT_ONCE,
        floor: FIRECRAWL_FLOOR,
        runOne: async (job) => {
          const done = await ctx.run(enrichSinglePlace, job);
          finished.push(done);
          return done;
        },
        credits: () => firecrawlRemainingCredits(process.env.FIRECRAWL_KEY),
        stop: (placeId) => stopEnriching(placeId),
      });
      for (const row of out.failed) console.error(runLog("error", `${row.placeId}: ${row.why}`));
      const held = out.held.length
        ? `; ${out.held.length} not started, Firecrawl has ${out.heldAtCredits} credits, under the floor of ${FIRECRAWL_FLOOR}`
        : "";
      console.log(runLog("finished", `${out.finished.length} of ${jobs.length} places, ${out.failed.length} failed${held}`));
      return out.finished;
    } catch (err) {
      console.error(runLog("error", `${finished.length} of ${jobs.length} places: ${thrownMessage(err)}`));
      const left = placesTheWaveDidNotFinish(jobs, finished);
      await Promise.all(left.map((placeId) => stopEnriching(placeId)));
      throw err;
    }
  },
);
