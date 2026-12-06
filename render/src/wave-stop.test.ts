import assert from "node:assert/strict";
import test from "node:test";
import { placesTheWaveDidNotFinish, runWaves } from "./wave-stop.ts";

test("a killed child in the current wave is stopped with the places not started", () => {
  const jobs = [
    { placeId: "a" },
    { placeId: "b" },
    { placeId: "c" },
    { placeId: "d" },
  ];
  // Wave size 2. `a` finished. `b` was killed before its own stop. `c` and `d` never started.
  assert.deepEqual(placesTheWaveDidNotFinish(jobs, [{ placeId: "a" }]), ["b", "c", "d"]);
});

test("a finished place is left alone", () => {
  assert.deepEqual(
    placesTheWaveDidNotFinish([{ placeId: "a" }, { placeId: "b" }], [{ placeId: "a" }, { placeId: "b" }]),
    [],
  );
});

// Money (MESITA-5977): one bad place must not abort the batch, and no wave
// starts once Firecrawl is under the floor.

function harness(opts: { fail?: string[]; credits?: (number | null)[] } = {}) {
  const ran: string[] = [];
  const stopped: string[] = [];
  const balance = [...(opts.credits ?? [])];
  let reads = 0;
  return {
    ran,
    stopped,
    reads: () => reads,
    opts: {
      atOnce: 2,
      floor: 100,
      runOne: async (job: { placeId: string }) => {
        ran.push(job.placeId);
        await new Promise((r) => setTimeout(r, job.placeId === "a" ? 5 : 0));
        if (opts.fail?.includes(job.placeId)) throw new Error(`bad ${job.placeId}`);
        return { placeId: job.placeId };
      },
      credits: async () => {
        reads++;
        return balance.length ? balance.shift()! : 1000;
      },
      stop: async (placeId: string) => {
        stopped.push(placeId);
      },
    },
  };
}

const jobs = (...ids: string[]) => ids.map((placeId) => ({ placeId }));

test("a place that fails beside a running one fails alone; the wave and the next waves go on", async () => {
  // `b` throws while `a` (same wave) is still running.
  const h = harness({ fail: ["b"] });
  const out = await runWaves(jobs("a", "b", "c"), h.opts);
  assert.deepEqual(out.finished, [{ placeId: "a" }, { placeId: "c" }]);
  assert.deepEqual(out.failed, [{ placeId: "b", why: "bad b" }]);
  assert.deepEqual(h.stopped, ["b"]);
  assert.deepEqual(h.ran, ["a", "b", "c"]);
  assert.deepEqual(out.held, []);
});

test("every place failing still runs every wave and stops each place once", async () => {
  const h = harness({ fail: ["a", "b", "c", "d"] });
  const out = await runWaves(jobs("a", "b", "c", "d"), h.opts);
  assert.equal(out.finished.length, 0);
  assert.deepEqual(h.stopped.sort(), ["a", "b", "c", "d"]);
});

test("under the Firecrawl floor no new wave starts and the rest are stopped", async () => {
  const h = harness({ credits: [99] });
  const out = await runWaves(jobs("a", "b", "c", "d", "e"), h.opts);
  assert.deepEqual(h.ran, ["a", "b"]);
  assert.deepEqual(out.held, ["c", "d", "e"]);
  assert.equal(out.heldAtCredits, 99);
  assert.deepEqual(h.stopped, ["c", "d", "e"]);
});

test("the first wave is not re-checked, the floor itself passes, and an unreadable balance does not halt a paid run", async () => {
  const h = harness({ credits: [100, null] });
  const out = await runWaves(jobs("a", "b", "c", "d", "e"), h.opts);
  assert.equal(h.reads(), 2);
  assert.equal(out.finished.length, 5);
  assert.deepEqual(out.held, []);
});
