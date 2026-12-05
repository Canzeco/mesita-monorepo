import { assertEquals, assertInstanceOf } from "jsr:@std/assert@1";
import { FakeTime } from "jsr:@std/testing@1/time";
import { PROBE_TIMEOUT_MS, ProbeTimeout, timedFetch } from "./api-health-kit.ts";

// MESITA-5639: the probe deadline covers the whole read. A vendor that sends
// its headers and then stalls the body ends like one that never answers.

function withFetch(fake: typeof fetch, run: (time: FakeTime) => Promise<void>): Promise<void> {
  const time = new FakeTime(Date.parse("2026-12-05T12:00:00Z"));
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  return run(time).finally(() => {
    globalThis.fetch = real;
    time.restore();
  });
}

/** 200 and headers at once; the body never sends a byte and never closes. */
const stalledBody = (() =>
  Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 200 }))) as typeof fetch;

Deno.test("timedFetch: headers and then a stalled body end at the probe timeout, as the timeout", async () => {
  await withFetch(stalledBody, async (time) => {
    let ended: unknown = null;
    const running = timedFetch("https://vendor.test/slow").then(
      () => (ended = "answered"),
      (err) => (ended = err),
    );
    await time.tickAsync(PROBE_TIMEOUT_MS - 1);
    assertEquals(ended, null, "it waits for the body, no longer than the timeout");
    await time.tickAsync(1);
    await running;
    assertInstanceOf(ended, ProbeTimeout);
    // The sweep (api-health.ts) reads exactly this as "No response within 8s".
    assertEquals([ended instanceof DOMException, (ended as DOMException).name], [true, "AbortError"]);
  });
});

Deno.test("timedFetch: a vendor that answers in time is handed back unchanged: status, headers and body", async () => {
  const answers = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429, headers: { "x-vendor": "v" } }),
    )) as typeof fetch;
  await withFetch(answers, async () => {
    const res = await timedFetch("https://vendor.test/ok");
    assertEquals([res.status, res.ok, res.headers.get("x-vendor")], [429, false, "v"]);
    assertEquals(await res.json(), { error: { message: "quota" } });
  });
  const empty = (() => Promise.resolve(new Response(null, { status: 204 }))) as typeof fetch;
  await withFetch(empty, async () => {
    const res = await timedFetch("https://vendor.test/empty");
    assertEquals([res.status, await res.text()], [204, ""]);
  });
});

Deno.test("timedFetch: a fetch that fails on its own is not a timeout, whatever its words", async () => {
  const broken = (() => Promise.reject(new TypeError("connection aborted by peer"))) as typeof fetch;
  await withFetch(broken, async () => {
    const err = await timedFetch("https://vendor.test/down").catch((e) => e);
    assertEquals([err instanceof ProbeTimeout, err.message], [false, "connection aborted by peer"]);
  });
});
