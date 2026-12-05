import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeTime } from "jsr:@std/testing@1/time";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { postCallHealth, type PostCallHealthInput, postCallWebhookProbe } from "./api-health-post-call-webhook.ts";
import { PROBE_TIMEOUT_MS } from "./api-health-kit.ts";

// MESITA-5565: the card must not read Healthy while the way back from a call
// is closed, and must not cry wolf over a stranger knocking on a public URL.

const NOW = Date.parse("2026-12-05T12:00:00Z");
const MIN = 60_000;

function input(over: Partial<PostCallHealthInput> = {}): PostCallHealthInput {
  return {
    secret: { env: true, stored: false },
    registration: { drift: [], lastFailure: null },
    receipts: { lastAcceptedMs: NOW - 12 * MIN, refused: [] },
    ...over,
  };
}

Deno.test("health: secret, registration and a recent accepted event read ok", () => {
  const h = postCallHealth(input(), NOW);
  assertEquals(h.verdict, "ok");
  assertStringIncludes(h.detail, "last accepted event 12 min ago");
  assertStringIncludes(h.detail, "nothing refused in the last day");
});

Deno.test("health: no secret, or a registration that drifted, is down", () => {
  assertEquals(postCallHealth(input({ secret: { env: false, stored: false } }), NOW).verdict, "down");
  const drifted = postCallHealth(
    input({ registration: { drift: ["event call_initiation_failure is off"], lastFailure: null } }),
    NOW,
  );
  assertEquals(drifted.verdict, "down");
  assertStringIncludes(drifted.detail, "event call_initiation_failure is off");
});

Deno.test("health: a refusal ElevenLabs also saw is degraded; a stranger's knock is not", () => {
  const refused = [{ outcome: "bad_signature", count: 2, lastMs: NOW - 180 * MIN }];
  const theirs = postCallHealth(
    input({
      registration: { drift: [], lastFailure: { code: 400, atMs: NOW - 180 * MIN } },
      receipts: { lastAcceptedMs: NOW - 12 * MIN, refused },
    }),
    NOW,
  );
  assertEquals(theirs.verdict, "degraded");
  assertStringIncludes(theirs.detail, "2 × bad_signature");
  const stranger = postCallHealth(input({ receipts: { lastAcceptedMs: NOW - 12 * MIN, refused } }), NOW);
  assertEquals(stranger.verdict, "ok");
  assertStringIncludes(stranger.detail, "not from ElevenLabs");
});

Deno.test("health: nothing accepted yet, or a workspace that could not be read, is degraded", () => {
  assertEquals(postCallHealth(input({ receipts: { lastAcceptedMs: null, refused: [] } }), NOW).verdict, "degraded");
  assertEquals(
    postCallHealth(input({ registration: { drift: null, error: "HTTP 401", lastFailure: null } }), NOW).verdict,
    "degraded",
  );
});

Deno.test("health: a request refused because the secret could not be read is Mesita's, whoever knocked", () => {
  const refused = [{ outcome: "config_read_failed", count: 1, lastMs: NOW - 5 * MIN }];
  const h = postCallHealth(input({ receipts: { lastAcceptedMs: NOW - 12 * MIN, refused } }), NOW);
  assertEquals(h.verdict, "degraded");
  assertStringIncludes(h.detail, "1 × config_read_failed");
});

// MESITA-5620: the card's two ElevenLabs reads end at the probe timeout.
function quietAdmin(): SupabaseClient {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "gte", "order", "limit"]) q[m] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(done);
  // The saved secret is read from Vault (MESITA-5623); here there is none.
  return { from: () => q, rpc: () => Promise.resolve({ data: null, error: null }) } as unknown as SupabaseClient;
}

Deno.test("probe: when ElevenLabs hangs the card answers at the probe timeout, registration unverified", async () => {
  const time = new FakeTime(NOW);
  const real = globalThis.fetch;
  let asked = 0;
  // An ElevenLabs that never answers: only the caller's abort ends the request.
  globalThis.fetch = ((_input: string | URL | Request, init?: RequestInit) => {
    asked++;
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("The signal has been aborted", "AbortError")));
    });
  }) as typeof fetch;
  try {
    let settled = false;
    const running = postCallWebhookProbe.run(
      { ELEVENLABS_KEY: "sk_test", ELEVENLABS_WEBHOOK_SECRET: "wsec_env" },
      { admin: quietAdmin(), supabaseUrl: "https://proj.supabase.co" },
    ).finally(() => (settled = true));
    await time.tickAsync(PROBE_TIMEOUT_MS - 1);
    assertEquals([asked, settled], [2, false], "both reads are out, and it waits no longer than the timeout");
    await time.tickAsync(1);
    const out = await running;
    const body = await out.res.json();
    assertEquals(out.verdict?.(body), "degraded");
    assertStringIncludes(out.detail(body), `registration UNVERIFIED (ElevenLabs did not answer within ${PROBE_TIMEOUT_MS / 1000}s)`);
  } finally {
    globalThis.fetch = real;
    time.restore();
  }
});

// MESITA-5639: the deadline covers the body too, and a timeout is the probe's
// own deadline, not a word in ElevenLabs' error.

function probeWith(fake: typeof fetch) {
  const time = new FakeTime(NOW);
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  const running = postCallWebhookProbe.run(
    { ELEVENLABS_KEY: "sk_test", ELEVENLABS_WEBHOOK_SECRET: "wsec_env" },
    { admin: quietAdmin(), supabaseUrl: "https://proj.supabase.co" },
  );
  const done = () => {
    globalThis.fetch = real;
    time.restore();
  };
  return { time, running, done };
}

Deno.test("probe: an ElevenLabs error that says abort is reported as that error, not as a timeout", async () => {
  const refuses = (() =>
    Promise.resolve(
      new Response(JSON.stringify({ detail: { message: "Request aborted: workspace suspended" } }), { status: 403 }),
    )) as typeof fetch;
  const { running, done } = probeWith(refuses);
  try {
    const out = await running;
    const body = await out.res.json();
    const detail = out.detail(body);
    assertEquals(out.verdict?.(body), "degraded");
    assertStringIncludes(detail, "registration UNVERIFIED (GET /v1/convai/settings → HTTP 403");
    assertStringIncludes(detail, "Request aborted: workspace suspended");
    assertEquals(detail.includes("did not answer within"), false);
  } finally {
    done();
  }
});

Deno.test("probe: ElevenLabs sends its headers and stalls the body: the card answers at the probe timeout", async () => {
  const stalled = (() =>
    Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 200 }))) as typeof fetch;
  const { time, running, done } = probeWith(stalled);
  try {
    let settled = false;
    running.finally(() => (settled = true));
    await time.tickAsync(PROBE_TIMEOUT_MS - 1);
    assertEquals(settled, false, "it waits for the body, no longer than the timeout");
    await time.tickAsync(1);
    const out = await running;
    const body = await out.res.json();
    assertEquals(out.verdict?.(body), "degraded");
    assertStringIncludes(out.detail(body), `registration UNVERIFIED (ElevenLabs did not answer within ${PROBE_TIMEOUT_MS / 1000}s)`);
  } finally {
    done();
  }
});

// MESITA-5852: the two reads run together, each with its own timeout flag.

Deno.test("probe: a fast 401 on settings beside a stalled webhooks read is reported as the 401; the stalled read alone is the timeout", async () => {
  const one401 = (stalls: string) =>
    ((input: string | URL | Request) =>
      new URL(String(input)).pathname === stalls
        ? new Promise<Response>(() => {})
        : Promise.resolve(new Response(JSON.stringify({ detail: "invalid_api_key" }), { status: 401 }))) as typeof fetch;
  const fast = probeWith(one401("/v1/workspace/webhooks"));
  try {
    await fast.time.tickAsync(PROBE_TIMEOUT_MS);
    const out = await fast.running;
    const detail = out.detail(await out.res.json());
    assertStringIncludes(detail, "registration UNVERIFIED (GET /v1/convai/settings → HTTP 401");
    assertEquals(detail.includes("did not answer within"), false);
  } finally {
    fast.done();
  }
  // The other way round, the read that is shown is the one that timed out.
  const slow = probeWith(one401("/v1/convai/settings"));
  try {
    await slow.time.tickAsync(PROBE_TIMEOUT_MS);
    const out = await slow.running;
    const detail = out.detail(await out.res.json());
    assertStringIncludes(detail, `registration UNVERIFIED (ElevenLabs did not answer within ${PROBE_TIMEOUT_MS / 1000}s)`);
  } finally {
    slow.done();
  }
});
