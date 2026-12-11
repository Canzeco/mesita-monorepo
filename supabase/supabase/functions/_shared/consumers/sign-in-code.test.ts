// MESITA-3405: the Send SMS hook trusts only Supabase Auth's signature (auth).
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  callingCode,
  deliverSignInCode,
  type SignInDelivery,
  hookTargetPhone,
  nanpAreaCode,
  phoneVerified,
  SIGN_IN_COUNTRY_MESSAGE,
  SIGN_IN_DAILY_MESSAGE,
  SIGN_IN_LIMIT_KEY,
  SIGN_IN_LIMIT_MESSAGE,
  signInLimitMessage,
  signInPhone,
  sendSignInSms,
  type SmsResult,
  type TwilioSendDeps,
  verifyHookSignature,
} from "./sign-in-code.ts";
import { type LimitTake, limitSubjectHash, MissingHashKeyError, readLimitTake } from "../core/limits.ts";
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
      const subject = await limitSubjectHash("test-phone-hash-key", phone);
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

// MESITA-6413: the shapes Auth (GoTrue) really sends. sms carries otp and
// phone, never sms_type; the pending number is user.new_phone.
Deno.test("a guest adding a phone (blank user.phone) gets the code on the new number", () => {
  const adding = { user: { phone: "", new_phone: "528125680835" }, sms: { otp: "123456", phone: "528125680835" } };
  assertEquals(hookTargetPhone(adding), PHONE);
  // Without sms.phone, new_phone alone still finds it.
  assertEquals(hookTargetPhone({ user: { phone: "", new_phone: "528125680835" }, sms: { otp: "123456" } }), PHONE);
});

Deno.test("a guest changing a phone gets the code on the NEW number, not the old one", () => {
  const changing = { user: { phone: "528199999999", new_phone: "528125680835" }, sms: { otp: "123456", phone: "528125680835" } };
  assertEquals(hookTargetPhone(changing), PHONE);
});

Deno.test("a sign-in code goes to the account's number", () => {
  assertEquals(hookTargetPhone({ user: { phone: "528125680835" }, sms: { otp: "123456", phone: "528125680835" } }), PHONE);
  assertEquals(hookTargetPhone({ user: { phone: "528125680835" }, sms: { otp: "123456" } }), PHONE);
  assertEquals(hookTargetPhone({ user: { phone: "" }, sms: { otp: "123456" } }), null);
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

Deno.test("MESITA-5905: no PHONE_HASH_KEY sends no code: either count's take fails closed with a 500 (auth)", async () => {
  const sent: string[] = [];
  const logs: string[] = [];
  const send = (phone: string): Promise<SmsResult> => {
    sent.push(phone);
    return Promise.resolve({ ok: true, sid: "SM1" });
  };
  const log = (line: Record<string, unknown>) => logs.push(JSON.stringify(line));
  const missing = () => Promise.reject(new MissingHashKeyError());
  const allowed = () => Promise.resolve(readLimitTake({ ok: true }));
  const perNumber = await deliverSignInCode(PHONE, "123456", { take: missing, takeDaily: allowed, send, log });
  const daily = await deliverSignInCode(PHONE, "123456", { take: allowed, takeDaily: missing, send, log });
  for (const outcome of [perNumber, daily]) {
    assertEquals(outcome.ok, false);
    if (!outcome.ok) assertEquals(outcome.status, 500);
  }
  assertEquals(sent.length, 0);
  assertEquals(logs.filter((l) => l.includes("hash_key_missing")).length, 2);
});

Deno.test("the refusal sentence: whole minutes, at least one, an hour when the time is unknown", () => {
  const now = Date.parse("2026-12-05T10:00:00Z");
  assertEquals(signInLimitMessage("2026-12-05T10:00:20Z", now), "Too many codes for this number. Try again in 1 minute.");
  assertEquals(signInLimitMessage("2026-12-05T10:41:01Z", now), "Too many codes for this number. Try again in 42 minutes.");
  assertEquals(signInLimitMessage(null, now), "Too many codes for this number. Try again in an hour.");
});

// ─── MESITA-5855: Twilio Verify, the Messaging fallback, the delivery row ──

type Call = { url: string; form: URLSearchParams; auth: string | null };

/** A stubbed Twilio: records each call and answers `status` with `body`;
 *  `cancel` answers a Verify cancel (POST …/Verifications/{To}), a status or
 *  a thrown error (default 404: no pending check). */
function stubTwilio(
  env: Record<string, string>,
  status = 201,
  body: Record<string, unknown> = {},
  cancel: { status: number; body?: Record<string, unknown> } | Error = { status: 404, body: { code: 20404 } },
) {
  const calls: Call[] = [];
  const logs: Record<string, unknown>[] = [];
  const deps: TwilioSendDeps = {
    env: (name) => env[name],
    fetch: (input, init) => {
      const url = String(input);
      calls.push({
        url,
        form: new URLSearchParams(String(init?.body ?? "")),
        auth: new Headers(init?.headers).get("authorization"),
      });
      if (/\/Verifications\/[^/]+$/.test(url)) {
        if (cancel instanceof Error) return Promise.reject(cancel);
        return Promise.resolve(new Response(JSON.stringify(cancel.body ?? {}), { status: cancel.status }));
      }
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    },
    log: (line) => logs.push(line),
  };
  return { calls, logs, deps };
}

const TWILIO = {
  TWILIO_ACCOUNT_SID: "AC00000000000000000000000000000001",
  TWILIO_AUTH_TOKEN: "test-token",
  TWILIO_MESSAGE_SERVICE_SID: "MG0000000000000000000000000000001",
};
const VE = "VEfedcba9876543210fedcba9876543210";
const SM = "SMfedcba9876543210fedcba9876543210";

Deno.test("with a Verify Service set, the code Auth made goes through Verify as a custom code", async () => {
  const { calls, deps } = stubTwilio({ ...TWILIO, TWILIO_VERIFY_SERVICE_SID: "VA0000000000000000000000000000001" }, 201, { sid: VE, status: "pending" });
  const r = await sendSignInSms(PHONE, "048213", deps);
  assertEquals(r, { ok: true, sid: VE, sender: "verify" });
  assertEquals(calls.length, 2);
  assertEquals(calls[1].url, "https://verify.twilio.com/v2/Services/VA0000000000000000000000000000001/Verifications");
  assertEquals(calls[1].form.get("To"), PHONE);
  assertEquals(calls[1].form.get("Channel"), "sms");
  assertEquals(calls[1].form.get("CustomCode"), "048213");
  assertEquals(calls[1].form.get("MessagingServiceSid"), null);
  assertEquals(calls[1].auth, `Basic ${btoa("AC00000000000000000000000000000001:test-token")}`);
});

// ─── MESITA-6619: a Resend cancels the pending Verify check first (auth) ──

const VERIFY_ENV = { ...TWILIO, TWILIO_VERIFY_SERVICE_SID: "VA0000000000000000000000000000001" };

Deno.test("Verify: the number's pending check is canceled before the new code is posted", async () => {
  const { calls, logs, deps } = stubTwilio(VERIFY_ENV, 201, { sid: VE, status: "pending" }, { status: 200, body: { sid: VE, status: "canceled" } });
  const r = await sendSignInSms(PHONE, "731904", deps);
  assertEquals(r, { ok: true, sid: VE, sender: "verify" });
  assertEquals(calls.length, 2);
  assertEquals(calls[0].url, `https://verify.twilio.com/v2/Services/VA0000000000000000000000000000001/Verifications/${encodeURIComponent(PHONE)}`);
  assertEquals([...calls[0].form.entries()], [["Status", "canceled"]]);
  assertEquals(calls[0].auth, `Basic ${btoa("AC00000000000000000000000000000001:test-token")}`);
  assertEquals(calls[1].form.get("CustomCode"), "731904");
  assertEquals(logs, []);
});

Deno.test("Verify: no pending check (404) is fine and logs nothing", async () => {
  const { calls, logs, deps } = stubTwilio(VERIFY_ENV, 201, { sid: VE }, { status: 404, body: { code: 20404, message: "not found" } });
  assertEquals(await sendSignInSms(PHONE, "048213", deps), { ok: true, sid: VE, sender: "verify" });
  assertEquals(calls.length, 2);
  assertEquals(logs, []);
});

Deno.test("Verify: a failed cancel is logged without the number and never blocks the send", async () => {
  const refused = stubTwilio(VERIFY_ENV, 201, { sid: VE }, {
    status: 429,
    body: { code: 20429, message: `Too many requests for ${PHONE}`, more_info: "https://www.twilio.com/docs/errors/20429" },
  });
  assertEquals(await sendSignInSms(PHONE, "048213", refused.deps), { ok: true, sid: VE, sender: "verify" });
  assertEquals(refused.calls.length, 2);
  assertEquals(refused.logs, [{
    fn: "webhook-auth-sms-send",
    outcome: "verify_cancel_failed",
    status: 429,
    twilio_code: 20429,
    more_info: "https://www.twilio.com/docs/errors/20429",
  }]);
  assert(!JSON.stringify(refused.logs).includes(PHONE.slice(1)));
  assert(!JSON.stringify(refused.logs).includes("048213"));

  const down = stubTwilio(VERIFY_ENV, 201, { sid: VE }, new Error("network down"));
  assertEquals(await sendSignInSms(PHONE, "048213", down.deps), { ok: true, sid: VE, sender: "verify" });
  assertEquals(down.calls.length, 2);
  assertEquals(down.logs.map((l) => [l.outcome, l.status]), [["verify_cancel_failed", 502]]);
});

Deno.test("with no Verify Service, the Messaging Service texts the code as before, with a status callback", async () => {
  const { calls, deps } = stubTwilio({ ...TWILIO, SUPABASE_URL: "https://example.supabase.co/" }, 201, { sid: SM });
  const r = await sendSignInSms(PHONE, "048213", deps);
  assertEquals(r, { ok: true, sid: SM, sender: "messaging" });
  assertEquals(calls[0].url, "https://api.twilio.com/2010-04-01/Accounts/AC00000000000000000000000000000001/Messages.json");
  assertEquals(calls[0].form.get("MessagingServiceSid"), "MG0000000000000000000000000000001");
  assertEquals(calls[0].form.get("Body"), "Your Mesita code is 048213\n\n@mesita.ai #048213");
  assertEquals(calls[0].form.get("StatusCallback"), "https://example.supabase.co/functions/v1/webhook-twilio-sms-status");
  // A blank Verify SID is no Verify SID.
  const blank = stubTwilio({ ...TWILIO, TWILIO_VERIFY_SERVICE_SID: "  " }, 201, { sid: SM });
  assertEquals((await sendSignInSms(PHONE, "048213", blank.deps)).ok, true);
  assert(blank.calls[0].url.includes("/Messages.json"));
});

Deno.test("a Twilio refusal keeps its error number for the sign-in form, through either sender", async () => {
  const verify = stubTwilio({ ...TWILIO, TWILIO_VERIFY_SERVICE_SID: "VA0000000000000000000000000000001" }, 400, {
    code: 60200,
    message: "Invalid parameter: To",
    more_info: "https://www.twilio.com/docs/errors/60200",
  });
  const v = await sendSignInSms(PHONE, "048213", verify.deps);
  assertEquals(v, {
    ok: false,
    status: 400,
    error: "Invalid parameter: To More information: https://www.twilio.com/docs/errors/60200",
    twilioCode: 60200,
    moreInfo: "https://www.twilio.com/docs/errors/60200",
  });
  const messaging = stubTwilio(TWILIO, 400, { code: 21211, message: "The 'To' number is not a valid phone number." });
  const m = await sendSignInSms(PHONE, "048213", messaging.deps);
  assertEquals(m.ok, false);
  if (!m.ok) assert(m.error.endsWith("https://www.twilio.com/docs/errors/21211"), m.error);
  // And the hook answers it as a 422 Auth shows.
  const out = await deliverSignInCode(PHONE, "048213", {
    take: () => Promise.resolve({ status: "allowed" } as LimitTake),
    send: () => Promise.resolve(v),
    log: () => {},
  });
  assertEquals(out, { ok: false, status: 422, message: v.ok ? "" : v.error });
});

Deno.test("no Twilio keys: nothing is called and the hook says so", async () => {
  const { calls, deps } = stubTwilio({ TWILIO_VERIFY_SERVICE_SID: "VA0000000000000000000000000000001" });
  assertEquals((await sendSignInSms(PHONE, "048213", deps)).ok, false);
  assertEquals(calls.length, 0);
});

Deno.test("each accepted text is recorded by SID, sender and calling code, never the number", async () => {
  const recorded: SignInDelivery[] = [];
  const logs: string[] = [];
  const deps = {
    take: () => Promise.resolve({ status: "allowed" } as LimitTake),
    send: () => Promise.resolve({ ok: true, sid: VE, sender: "verify" } as SmsResult),
    record: (d: SignInDelivery) => {
      recorded.push(d);
      return Promise.resolve();
    },
    log: (line: Record<string, unknown>) => logs.push(JSON.stringify(line)),
  };
  assertEquals((await deliverSignInCode(PHONE, "123456", deps)).ok, true);
  assertEquals(recorded, [{ sid: VE, sender: "verify", countryCode: "52" }]);
  for (const line of [...logs, JSON.stringify(recorded)]) {
    assert(!line.includes("8125680835"), line);
    assert(!line.includes("123456"), line);
  }
});

Deno.test("a record that fails still signs the guest in, and is logged", async () => {
  const logs: string[] = [];
  const out = await deliverSignInCode(PHONE, "123456", {
    take: () => Promise.resolve({ status: "allowed" } as LimitTake),
    send: () => Promise.resolve({ ok: true, sid: SM }),
    record: () => Promise.reject(new Error("relation does not exist")),
    log: (line) => logs.push(JSON.stringify(line)),
  });
  assertEquals(out, { ok: true, sid: SM });
  assertEquals(logs.filter((l) => l.includes("delivery_record_failed")).length, 1);
});

Deno.test("a refused or failed send records nothing", async () => {
  const recorded: SignInDelivery[] = [];
  const record = (d: SignInDelivery) => {
    recorded.push(d);
    return Promise.resolve();
  };
  await deliverSignInCode(PHONE, "123456", {
    take: () => Promise.resolve({ status: "allowed" } as LimitTake),
    send: () => Promise.resolve({ ok: false, status: 400, error: "no" }),
    record,
    log: () => {},
  });
  await deliverSignInCode(PHONE, "123456", {
    take: () => Promise.resolve({ status: "refused", retryAt: null } as LimitTake),
    send: () => Promise.resolve({ ok: true, sid: SM }),
    record,
    log: () => {},
  });
  assertEquals(recorded.length, 0);
});

Deno.test("calling codes: one, two or three digits", () => {
  assertEquals(callingCode("+528125680835"), "52");
  assertEquals(callingCode("+14155550100"), "1");
  assertEquals(callingCode("+34612345678"), "34");
  assertEquals(callingCode("+50212345678"), "502");
  assertEquals(callingCode("+79161234567"), "7");
  assertEquals(callingCode("12"), null);
});

// ─── MESITA-6174: where a code may go, and how many a day ───────────────────

const allowed = () => Promise.resolve({ status: "allowed" } as LimitTake);

Deno.test("a number outside the allowed countries is refused before any slot or text", async () => {
  let taken = 0;
  let sent = 0;
  const out = await deliverSignInCode("+2348012345678", "123456", {
    take: () => (taken++, allowed()),
    takeDaily: () => (taken++, allowed()),
    send: () => (sent++, Promise.resolve({ ok: true, sid: SM } as SmsResult)),
    log: () => {},
  });
  assertEquals(out, { ok: false, status: 403, message: SIGN_IN_COUNTRY_MESSAGE });
  assertEquals([taken, sent], [0, 0]);
});

Deno.test("MESITA-6607: a Caribbean +1 number is refused like a country off the list; a US and a Canadian number are texted (auth/money)", async () => {
  const run = async (phone: string) => {
    let taken = 0;
    const sent: string[] = [];
    const logs: Record<string, unknown>[] = [];
    const out = await deliverSignInCode(phone, "123456", {
      take: () => (taken++, allowed()),
      takeDaily: () => (taken++, allowed()),
      send: (to) => (sent.push(to), Promise.resolve({ ok: true, sid: SM } as SmsResult)),
      log: (line) => logs.push(line),
    });
    return { out, taken, sent, logs };
  };
  for (const phone of ["+18765550100", "+12845550100", "+16495550100", "+17875550100", "+18095550100"]) {
    const r = await run(phone);
    assertEquals(r.out, { ok: false, status: 403, message: SIGN_IN_COUNTRY_MESSAGE }, phone);
    assertEquals([r.taken, r.sent.length], [0, 0], phone);
    assertEquals(r.logs, [{ fn: "webhook-auth-sms-send", outcome: "country_refused", country_code: "1", area_code: phone.slice(2, 5) }]);
    assert(!JSON.stringify(r.logs).includes(phone.slice(1)), "the number is never logged");
  }
  for (const phone of ["+14155550100", "+12125550100", "+14165550100", "+16045550100"]) {
    const r = await run(phone);
    assertEquals(r.out, { ok: true, sid: SM }, phone);
    assertEquals(r.sent, [phone]);
  }
  assertEquals(nanpAreaCode("+18765550100"), "876");
  assertEquals(nanpAreaCode("+528125680835"), null);
});

Deno.test("the day's count spent refuses the text; a failed count lets it through", async () => {
  let sent = 0;
  const send = () => (sent++, Promise.resolve({ ok: true, sid: SM } as SmsResult));
  const spent = await deliverSignInCode(PHONE, "123456", {
    take: allowed,
    takeDaily: () => Promise.resolve({ status: "refused", retryAt: null } as LimitTake),
    send,
    log: () => {},
  });
  assertEquals(spent, { ok: false, status: 429, message: SIGN_IN_DAILY_MESSAGE });
  assertEquals(sent, 0);
  const broken = await deliverSignInCode(PHONE, "123456", {
    take: allowed,
    takeDaily: () => Promise.resolve({ status: "failed", error: "down" } as LimitTake),
    send,
    log: () => {},
  });
  assertEquals(broken.ok, true);
  assertEquals(sent, 1);
});

Deno.test("a refused number does not spend the day's count", async () => {
  let daily = 0;
  const out = await deliverSignInCode(PHONE, "123456", {
    take: () => Promise.resolve({ status: "refused", retryAt: null } as LimitTake),
    takeDaily: () => (daily++, allowed()),
    send: () => Promise.resolve({ ok: true, sid: SM } as SmsResult),
    log: () => {},
  });
  assertEquals(out.ok, false);
  assertEquals(daily, 0);
});

Deno.test("a failed send logs Twilio's code and link, never its message", async () => {
  const logs: string[] = [];
  await deliverSignInCode(PHONE, "123456", {
    take: allowed,
    send: () => Promise.resolve({ ok: false, status: 400, error: "The number +528125680835 is bad", twilioCode: 21211, moreInfo: "https://www.twilio.com/docs/errors/21211" } as SmsResult),
    log: (line) => logs.push(JSON.stringify(line)),
  });
  const line = logs.join("\n");
  assert(line.includes("21211"), line);
  assert(!line.includes("8125680835"), line);
});

Deno.test("no Messaging Service SID and no Verify Service: nothing is texted", async () => {
  const { calls, deps } = stubTwilio(TWILIO_NO_SERVICE);
  const r = await sendSignInSms(PHONE, "048213", deps);
  assertEquals(r, { ok: false, status: 500, error: "Twilio is not configured" });
  assertEquals(calls.length, 0);
});

const TWILIO_NO_SERVICE = { TWILIO_ACCOUNT_SID: "AC00000000000000000000000000000001", TWILIO_AUTH_TOKEN: "test-token" };
