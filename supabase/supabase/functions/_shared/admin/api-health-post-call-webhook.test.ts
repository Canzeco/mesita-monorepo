import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { postCallHealth, type PostCallHealthInput } from "./api-health-post-call-webhook.ts";
import { checkPostCallSignature } from "../reservations/call-webhook.ts";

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

async function sign(secret: string, t: number, raw: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `t=${t},v0=${hex}`;
}

Deno.test("gate: either secret opens the door; no secret, a wrong one and an old event do not", async () => {
  const t = 1_800_000_000;
  const raw = '{"type":"call_initiation_failure"}';
  const header = await sign("saved-by-sync", t, raw);
  assertEquals((await checkPostCallSignature(raw, header, ["old-env-secret", "saved-by-sync"], t)).ok, true);
  assertEquals(await checkPostCallSignature(raw, header, ["", " "], t), { ok: false, code: "not_configured" });
  assertEquals(await checkPostCallSignature(raw, header, ["old-env-secret"], t), { ok: false, code: "bad_signature" });
  assertEquals(
    await checkPostCallSignature(raw, header, ["old-env-secret", "saved-by-sync"], t + 3 * 60 * 60),
    { ok: false, code: "stale_event" },
  );
  assertEquals(await checkPostCallSignature(raw + " ", header, ["saved-by-sync"], t), { ok: false, code: "bad_signature" });
});
