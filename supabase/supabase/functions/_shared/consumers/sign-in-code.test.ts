// MESITA-3405: the Send SMS hook trusts only Supabase Auth's signature (auth).
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  deliverSignInCode,
  hookTargetPhone,
  phoneVerified,
  SIGN_IN_LIMIT_KEY,
  SIGN_IN_LIMIT_MESSAGE,
  signInLimitMessage,
  signInPhone,
  type SmsResult,
  verifyHookSignature,
} from "./sign-in-code.ts";
import { type LimitTake, limitSubjectHash, readLimitTake } from "../core/limits.ts";
import { callTwiml } from "../business/place-call-code.ts";

const KEY = btoa("a-thirty-two-byte-test-key-12345");
const SECRET = `v1,whsec_${KEY}`;

async function sign(id: string, ts: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(KEY), (c) => c.charCodeAt(0)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`));
  return btoa(String.fromCharCode(...new Uint8Array(mac)));
}

function headers(id: string, ts: string, sig: string): Headers {
  return new Headers({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": sig });
}

Deno.test("a correctly signed, fresh hook call passes", async () => {
  const body = '{"user":{"phone":"528125680835"},"sms":{"otp":"123456"}}';
  const now = 1_800_000_000;
  const sig = await sign("msg_1", String(now), body);
  assert(await verifyHookSignature(SECRET, headers("msg_1", String(now), `v1,${sig}`), body, now));
  assert(await verifyHookSignature(SECRET, headers("msg_1", String(now), `v1,bogus v1,${sig}`), body, now));
});

Deno.test("a forged, altered or stale hook call fails", async () => {
  const body = '{"user":{"phone":"528125680835"},"sms":{"otp":"123456"}}';
  const now = 1_800_000_000;
  const sig = await sign("msg_1", String(now), body);
  assertEquals(await verifyHookSignature(SECRET, headers("msg_1", String(now), `v1,${sig}`), body.replace("123456", "000000"), now), false);
  assertEquals(await verifyHookSignature(`v1,whsec_${btoa("another-key-another-key-another!")}`, headers("msg_1", String(now), `v1,${sig}`), body, now), false);
  assertEquals(await verifyHookSignature(SECRET, headers("msg_1", String(now), `v1,${sig}`), body, now + 301), false);
  assertEquals(await verifyHookSignature(SECRET, new Headers(), body, now), false);
});

Deno.test("Auth's digits and the browser's E.164 are the same phone", () => {
  assertEquals(signInPhone("528125680835"), "+528125680835");
  assertEquals(signInPhone("+52 81 2568 0835"), "+528125680835");
  assertEquals(signInPhone("123"), null);
  assertEquals(signInPhone(null), null);
});

Deno.test("the sign-in call says a sign-in code, not a claim", () => {
  const es = callTwiml("048213", "+525512345678", "sign_in");
  assert(es.includes("para entrar"));
  assertEquals(es.split("0. 4. 8. 2. 1. 3").length - 1, 2);
  assert(callTwiml("048213", "+525512345678").includes("reclamar"));
});

Deno.test("MESITA-5295: the profile phone is Verified only when it is the Auth account's number", () => {
  assertEquals(phoneVerified("+528125680835", "528125680835"), true);
  assertEquals(phoneVerified("+528125680835", "528199999999"), false);
  assertEquals(phoneVerified("+528125680835", ""), false);
  assertEquals(phoneVerified(null, "528125680835"), false);
});

// ─── MESITA-5758: sign_in_codes_per_phone_hour ──────────────────────

/** limit_take's rule (MESITA-5708), in memory: max takes per subject inside
 *  the window, else one hit and the time the oldest take leaves it. Answers
 *  in limit_take's jsonb shape, read by the same readLimitTake. */
function fakeLimits(max = 5, windowMs = 3_600_000) {
  const takes = new Map<string, number[]>();
  const hits: { key: string; subject: string; at: number }[] = [];
  const subjects: string[] = [];
  let now = Date.parse("2026-12-05T10:00:00Z");
  return {
    hits,
    subjects,
    now: () => now,
    advance: (ms: number) => (now += ms),
    async take(phone: string): Promise<LimitTake> {
      const subject = await limitSubjectHash("test-service-key", phone);
      subjects.push(subject);
      const live = (takes.get(subject) ?? []).filter((t) => t > now - windowMs);
      if (live.length < max) {
        takes.set(subject, [...live, now]);
        return readLimitTake({ ok: true });
      }
      takes.set(subject, live);
      hits.push({ key: SIGN_IN_LIMIT_KEY, subject, at: now });
      return readLimitTake({ ok: false, code: "limit", max, retry_at: new Date(live[0] + windowMs).toISOString() });
    },
  };
}

function harness(limits = fakeLimits()) {
  const sent: string[] = [];
  const logs: string[] = [];
  const deps = {
    take: (phone: string) => limits.take(phone),
    send: (phone: string, _code: string): Promise<SmsResult> => {
      sent.push(phone);
      return Promise.resolve({ ok: true, sid: `SM${sent.length}` });
    },
    log: (line: Record<string, unknown>) => logs.push(JSON.stringify(line)),
    nowMs: limits.now,
  };
  return { limits, sent, logs, deps };
}

const PHONE = "+528125680835";

Deno.test("five codes inside the hour all send; the sixth sends no SMS and answers 429 with the wait (auth)", async () => {
  const { limits, sent, deps } = harness();
  for (let i = 0; i < 5; i++) {
    assertEquals((await deliverSignInCode(PHONE, "123456", deps)).ok, true);
    limits.advance(60_000);
  }
  const sixth = await deliverSignInCode(PHONE, "123456", deps);
  assertEquals(sent.length, 5);
  assertEquals(sixth.ok, false);
  if (sixth.ok) return;
  assertEquals(sixth.status, 429);
  // The first take was 5 minutes ago: its slot frees in 55 minutes.
  assertEquals(sixth.message, "Too many codes for this number. Try again in 55 minutes.");
  assert(sixth.message.startsWith(SIGN_IN_LIMIT_MESSAGE));
});

Deno.test("after the window a code sends again; another number was never held", async () => {
  const { limits, sent, deps } = harness();
  for (let i = 0; i < 6; i++) await deliverSignInCode(PHONE, "123456", deps);
  assertEquals(sent.length, 5);
  assertEquals((await deliverSignInCode("+525512345678", "123456", deps)).ok, true);
  limits.advance(3_600_001);
  assertEquals((await deliverSignInCode(PHONE, "123456", deps)).ok, true);
  assertEquals(sent.length, 7);
});

Deno.test("a phone_change code counts against the NEW number", async () => {
  const { sent, deps } = harness();
  const change = { user: { phone: "528199999999", phone_change: "528125680835" }, sms: { sms_type: "phone_change" } };
  assertEquals(hookTargetPhone(change), PHONE);
  assertEquals(hookTargetPhone({ user: { phone: "528199999999" }, sms: { sms_type: "sms" } }), "+528199999999");
  for (let i = 0; i < 5; i++) await deliverSignInCode(PHONE, "123456", deps);
  const sixth = await deliverSignInCode(hookTargetPhone(change)!, "123456", deps);
  assertEquals(sixth.ok, false);
  assertEquals(sent.length, 5);
  // The old number still has all five.
  for (let i = 0; i < 5; i++) assertEquals((await deliverSignInCode("+528199999999", "123456", deps)).ok, true);
});

Deno.test("each refusal logs one hit, and no number or code is in clear anywhere", async () => {
  const { limits, logs, deps } = harness();
  for (let i = 0; i < 7; i++) await deliverSignInCode(PHONE, "123456", deps);
  assertEquals(limits.hits.length, 2);
  for (const subject of [...limits.subjects, ...limits.hits.map((h) => h.subject)]) {
    assert(/^[0-9a-f]{64}$/.test(subject), subject);
    assert(!subject.includes("8125680835"));
  }
  assertEquals(logs.filter((l) => l.includes("limit_refused")).length, 2);
  for (const line of logs) {
    assert(!line.includes("8125680835"), line);
    assert(!line.includes("123456"), line);
  }
});

Deno.test("a failed take sends the code and logs the failure", async () => {
  const sent: string[] = [];
  const logs: string[] = [];
  const send = (phone: string): Promise<SmsResult> => {
    sent.push(phone);
    return Promise.resolve({ ok: true, sid: "SM1" });
  };
  const log = (line: Record<string, unknown>) => logs.push(JSON.stringify(line));
  const failed = await deliverSignInCode(PHONE, "123456", {
    take: () => Promise.resolve({ status: "failed", error: "limit_take: connection refused" }),
    send,
    log,
  });
  const thrown = await deliverSignInCode(PHONE, "123456", { take: () => Promise.reject(new Error("boom")), send, log });
  assertEquals([failed.ok, thrown.ok], [true, true]);
  assertEquals(sent.length, 2);
  assertEquals(logs.filter((l) => l.includes("limit_take_failed")).length, 2);
});

Deno.test("the refusal sentence: whole minutes, at least one, an hour when the time is unknown", () => {
  const now = Date.parse("2026-12-05T10:00:00Z");
  assertEquals(signInLimitMessage("2026-12-05T10:00:20Z", now), "Too many codes for this number. Try again in 1 minute.");
  assertEquals(signInLimitMessage("2026-12-05T10:41:01Z", now), "Too many codes for this number. Try again in 42 minutes.");
  assertEquals(signInLimitMessage(null, now), "Too many codes for this number. Try again in an hour.");
});
