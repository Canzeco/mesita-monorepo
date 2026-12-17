// Phone sign-in by SMS (MESITA-3405). Supabase Auth makes the code and
// checks it; its Send SMS hook (webhook-auth-sms-send) hands us the code
// and we text it (MESITA-4318: never a call). Pure helpers plus
// the one Twilio send. MESITA-5758: each code first takes a slot of the
// per-number limit (deliverSignInCode).
//
// MESITA-5855: two senders. With TWILIO_VERIFY_SERVICE_SID set, the code
// Auth made goes through that Twilio Verify Service as a custom code, and
// Twilio picks the sender for each country. Without it, the Messaging
// Service texts it as before. Either way Auth still checks the code, and
// each accepted text is one row of sign_in_sms_deliveries (sid, sender,
// country calling code, never the number) whose status Twilio reports to
// webhook-twilio-sms-status. MESITA-6619: the Verify sender first cancels
// the number's pending check, so a Resend's new code is the one Twilio holds.

import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { phoneDigits } from "../core/phone.ts";
import { type LimitKey, type LimitTake, MissingHashKeyError } from "../core/limits.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** The host of the web app, for the WebOTP line (`@host #code`) that lets
 *  the browser fill the code in from the text. */
const SIGN_IN_WEB_HOST = "mesita.ai";

/** The SMS text — the words of [auth.sms] template in config.toml, then the
 *  WebOTP line. */
function signInSmsBody(code: string): string {
  return `Your Mesita code is ${code}\n\n@${SIGN_IN_WEB_HOST} #${code}`;
}

// ─── Where a code may be texted (MESITA-6174) ───────────────────────
//
// SMS pumping: a bot asks for codes to premium or far-off numbers, and each
// text costs money. Two guards in deliverSignInCode, before Twilio is asked:
// only these country calling codes are texted (Mexico first, then the
// countries guests sign in from; for +1, only US and Canada area codes,
// MESITA-6607), and every text takes one slot of
// sign_in_codes_per_day, one count for everyone (Admin › Limits).
// Dashboard settings that belong with them, set in Supabase Auth (not in this
// file's reach): rate limits for SMS sent per hour, and CAPTCHA protection
// (Cloudflare Turnstile or hCaptcha) on sign-in; recorded in config.toml.

const SIGN_IN_ALLOWED_CALLING_CODES: ReadonlySet<string> = new Set([
  "1", "52", "55", "54", "56", "57", "51", "34", "351", "44", "33", "49", "39",
]);

/** MESITA-6607: +1 is the whole North American numbering plan, not only the
 *  US and Canada. These area codes are the plan's other members (the
 *  Caribbean and Atlantic islands, classic SMS-pumping routes) and the US
 *  territories, where guests are not a market yet. Refused like a country
 *  off the list; every other +1 area code (US and Canada) is texted. */
const SIGN_IN_REFUSED_NANP_AREA_CODES: ReadonlySet<string> = new Set([
  "242", "246", "264", "268", "284", "340", "345", "441", "473", "649", "658", "664", "670", "671",
  "684", "721", "758", "767", "784", "787", "809", "829", "849", "868", "869", "876", "939",
]);

/** The area code of a +1 number ("+18765550100" → "876"), or null. */
export function nanpAreaCode(e164: string): string | null {
  const digits = signInPhone(e164)?.slice(1);
  return digits?.startsWith("1") && digits.length >= 4 ? digits.slice(1, 4) : null;
}

/** Whether the hook texts a code to this number: its calling code is on the
 *  list and, for +1, its area code is in the US or Canada. Mesita Line rings
 *  back only these numbers too (line-account.ts, MESITA-7191). */
export function signInDestinationAllowed(e164: string): boolean {
  const country = callingCode(e164);
  if (!country || !SIGN_IN_ALLOWED_CALLING_CODES.has(country)) return false;
  if (country !== "1") return true;
  const area = nanpAreaCode(e164);
  return area !== null && !SIGN_IN_REFUSED_NANP_AREA_CODES.has(area);
}

/** The refusal Auth shows for a country the hook does not text. */
export const SIGN_IN_COUNTRY_MESSAGE = "Sign-in codes by text are not available for this country yet.";

/** The refusal Auth shows when the day's global count is spent. */
export const SIGN_IN_DAILY_MESSAGE = "Sign-in codes are paused for now. Try again later.";

/** Auth hands the phone as digits ("528125680835"); the browser sends E.164.
 *  Both become "+528125680835", or null when it can't be a phone. */
export function signInPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = phoneDigits(raw);
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}

/** Where the hook's code goes (MESITA-6413). Auth (GoTrue) names the target
 *  number in sms.phone: the NEW number on a phone change, the account's on a
 *  sign-in. It never sends sms_type, and its User JSON calls the pending
 *  number new_phone, not phone_change; reading sms.phone first is what lets
 *  a Google or email guest adding a phone (blank user.phone) get a code
 *  rather than a 400. Without sms.phone
 *  (an older Auth), a pending new_phone wins only over a blank user.phone or
 *  on sms_type "phone_change"; phone_change is read as a last fallback. */
export function hookTargetPhone(payload: {
  user?: { phone?: unknown; new_phone?: unknown; phone_change?: unknown };
  sms?: { otp?: unknown; phone?: unknown; sms_type?: unknown };
}): string | null {
  const target = signInPhone(payload.sms?.phone);
  if (target) return target;
  const changing = signInPhone(payload.user?.new_phone) ?? signInPhone(payload.user?.phone_change);
  if (payload.sms?.sms_type === "phone_change" && changing) return changing;
  return signInPhone(payload.user?.phone) ?? changing;
}

// ─── The per-number limit (MESITA-5758) ─────────────────────────────
//
// Every code, sign-in and phone_change alike, takes one slot of
// sign_in_codes_per_phone_hour (public.app_limits, Admin › Limits) for the
// number it goes to, before Twilio is asked. The subject is a keyed hash of
// the E.164 number, never the number. Refused: no SMS, and Auth shows the
// guest SIGN_IN_LIMIT_MESSAGE with the minutes until a slot frees (the web
// matches its first words and says it in the guest's language). A take that
// fails (the database is down) sends the code anyway and logs: a broken
// counter must not lock every guest out of sign-in.

export const SIGN_IN_LIMIT_KEY: LimitKey = "sign_in_codes_per_phone_hour";

/** The global count of texts a day (MESITA-6174). */
export const SIGN_IN_DAILY_KEY: LimitKey = "sign_in_codes_per_day";

/** The refusal's first words: the guest app's sign-in form shows them. */
export const SIGN_IN_LIMIT_MESSAGE = "Too many codes for this number.";

/** The sentence Auth shows on a refusal: when the window frees, in whole
 *  minutes (at least 1), from limit_take's retry_at. */
export function signInLimitMessage(retryAt: string | null, nowMs = Date.now()): string {
  const at = retryAt ? Date.parse(retryAt) : NaN;
  if (!Number.isFinite(at)) return `${SIGN_IN_LIMIT_MESSAGE} Try again in an hour.`;
  const minutes = Math.max(1, Math.ceil((at - nowMs) / 60_000));
  return `${SIGN_IN_LIMIT_MESSAGE} Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

/** One accepted text, as sign_in_sms_deliveries keeps it (MESITA-5855). */
export type SignInDelivery = { sid: string; sender: SmsSender; countryCode: string };

type SignInCodeDeps = {
  /** One take of SIGN_IN_LIMIT_KEY for this number (hashing is the caller's). */
  take: (phone: string) => Promise<LimitTake>;
  /** One take of SIGN_IN_DAILY_KEY, the count for everyone together
   *  (MESITA-6174). Left out, no daily cap is asked. */
  takeDaily?: () => Promise<LimitTake>;
  send: (phone: string, code: string) => Promise<SmsResult>;
  /** Keeps the accepted text's row (MESITA-5855). A failure is logged and
   *  the guest still signs in: the code already went out. */
  record?: (delivery: SignInDelivery) => Promise<void>;
  /** One JSON log line; never given the number or the code. */
  log: (line: Record<string, unknown>) => void;
  nowMs?: () => number;
};

/** The hook's answer: sent, or an error Auth shows (status rides in http_code). */
type SignInCodeOutcome =
  | { ok: true; sid: string | null }
  | { ok: false; status: number; message: string };

function hashKeyMissing(deps: SignInCodeDeps, fn: string): SignInCodeOutcome {
  deps.log({ fn, outcome: "hash_key_missing" });
  return { ok: false, status: 500, message: "Server misconfigured" };
}

/** Checks the country, takes the number's slot and the day's slot, then texts
 *  the code. */
export async function deliverSignInCode(phone: string, code: string, deps: SignInCodeDeps): Promise<SignInCodeOutcome> {
  const fn = "webhook-auth-sms-send";
  const country = callingCode(phone);
  if (!signInDestinationAllowed(phone)) {
    // The area code is three digits of the plan, never the number.
    const area = country === "1" ? nanpAreaCode(phone) : null;
    deps.log({ fn, outcome: "country_refused", country_code: country, ...(area ? { area_code: area } : {}) });
    return { ok: false, status: 403, message: SIGN_IN_COUNTRY_MESSAGE };
  }
  let take: LimitTake;
  try {
    take = await deps.take(phone);
  } catch (err) {
    // MESITA-5905: no PHONE_HASH_KEY fails closed; any other throw is a take
    // that could not be asked, which sends anyway.
    if (err instanceof MissingHashKeyError) return hashKeyMissing(deps, fn);
    take = { status: "failed", error: String(err) };
  }
  if (take.status === "refused") {
    deps.log({ fn, outcome: "limit_refused", key: SIGN_IN_LIMIT_KEY, retry_at: take.retryAt });
    return { ok: false, status: 429, message: signInLimitMessage(take.retryAt, (deps.nowMs ?? Date.now)()) };
  }
  if (take.status === "failed") {
    deps.log({ fn, outcome: "limit_take_failed", key: SIGN_IN_LIMIT_KEY, error: take.error });
  }
  if (deps.takeDaily) {
    let daily: LimitTake;
    try {
      daily = await deps.takeDaily();
    } catch (err) {
      if (err instanceof MissingHashKeyError) return hashKeyMissing(deps, fn);
      daily = { status: "failed", error: String(err) };
    }
    if (daily.status === "refused") {
      deps.log({ fn, outcome: "limit_refused", key: SIGN_IN_DAILY_KEY, retry_at: daily.retryAt });
      return { ok: false, status: 429, message: SIGN_IN_DAILY_MESSAGE };
    }
    if (daily.status === "failed") {
      deps.log({ fn, outcome: "limit_take_failed", key: SIGN_IN_DAILY_KEY, error: daily.error });
    }
  }
  const sms = await deps.send(phone, code);
  if (!sms.ok) {
    // Twilio's code and link only: its message can quote the guest's number.
    deps.log({ fn, outcome: "sms_failed", status: sms.status, twilio_code: sms.twilioCode ?? null, more_info: sms.moreInfo ?? null });
    return { ok: false, status: sms.status >= 400 && sms.status < 500 ? 422 : 502, message: sms.error };
  }
  const sender = sms.sender ?? "messaging";
  const countryCode = callingCode(phone);
  deps.log({ fn, outcome: "sent", sender, message_sid: sms.sid, country_code: countryCode });
  if (deps.record && sms.sid && countryCode) {
    try {
      await deps.record({ sid: sms.sid, sender, countryCode });
    } catch (err) {
      deps.log({ fn, outcome: "delivery_record_failed", sender, message_sid: sms.sid, error: String(err) });
    }
  }
  return { ok: true, sid: sms.sid };
}

// ITU-T E.164 country calling codes of one and two digits; every other code
// has three. Enough to group deliveries by country without the number.
const CALLING_CODES_1 = new Set(["1", "7"]);
const CALLING_CODES_2 = new Set([
  "20", "27", "30", "31", "32", "33", "34", "36", "39", "40", "41", "43", "44", "45", "46", "47", "48", "49",
  "51", "52", "53", "54", "55", "56", "57", "58", "60", "61", "62", "63", "64", "65", "66", "81", "82", "84",
  "86", "90", "91", "92", "93", "94", "95", "98",
]);

/** Keeps one accepted text's row of sign_in_sms_deliveries, the table's one
 *  writer (its status is moved by sign_in_sms_delivery_status). A second
 *  send with the same SID (Verify resending a pending verification) keeps
 *  the first row. */
export async function recordSignInDelivery(admin: SupabaseClient, d: SignInDelivery): Promise<void> {
  const { error } = await admin
    .from("sign_in_sms_deliveries")
    .upsert({ sid: d.sid, sender: d.sender, country_code: d.countryCode }, { onConflict: "sid", ignoreDuplicates: true });
  if (error) throw new Error(`sign_in_sms_deliveries: ${error.message}`);
}

/** The country calling code of an E.164 number ("+52…" → "52"), or null. */
export function callingCode(e164: string): string | null {
  const digits = signInPhone(e164)?.slice(1);
  if (!digits) return null;
  if (CALLING_CODES_1.has(digits.slice(0, 1))) return digits.slice(0, 1);
  if (CALLING_CODES_2.has(digits.slice(0, 2))) return digits.slice(0, 2);
  return digits.slice(0, 3);
}

/** MESITA-5295: the profile's phone is Verified when it is the number on the
 *  Auth account, which Auth only sets after the guest typed its SMS code
 *  (a phone sign-in, or a Google/email guest verifying on Me). A typed
 *  profile number that isn't the Auth one is Not verified. */
export function phoneVerified(profilePhone: unknown, authPhone: unknown): boolean {
  const profile = signInPhone(profilePhone);
  return profile !== null && profile === signInPhone(authPhone);
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToB64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

/**
 * Checks a Supabase Auth hook call (Standard Webhooks): the signature header
 * holds one or more `v1,<base64 HMAC-SHA256 of "id.timestamp.body">`, keyed
 * by the secret's base64 part (`v1,whsec_<base64>`). The timestamp must be
 * within 5 minutes.
 */
export async function verifyHookSignature(
  secret: string,
  headers: Headers,
  body: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const id = headers.get("webhook-id");
  const ts = headers.get("webhook-timestamp");
  const sigs = headers.get("webhook-signature");
  if (!id || !ts || !sigs) return false;
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > 300) return false;
  const keyB64 = secret.trim().replace(/^v1,/, "").replace(/^whsec_/, "");
  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    keyBytes = b64ToBytes(keyB64);
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = bytesToB64(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  return sigs.split(" ").some((s) => {
    const [version, sig] = s.split(",");
    return version === "v1" && !!sig && timingSafeEqual(sig, expected);
  });
}

/** MESITA-6174: whether this webhook-id was already handled (a replayed hook
 *  call). A record that cannot be made says no and logs: the per-number and
 *  daily limits still stand. */
export async function hookReplayed(admin: SupabaseClient, webhookId: string | null): Promise<boolean> {
  const seen = await admin.rpc("sign_in_hook_first_seen", { p_webhook_id: webhookId ?? "" });
  if (seen.error) {
    console.error(JSON.stringify({ fn: "webhook-auth-sms-send", outcome: "replay_check_failed", error: seen.error.message }));
    return false;
  }
  if (seen.data !== false) return false;
  console.error(JSON.stringify({ fn: "webhook-auth-sms-send", outcome: "replay_refused" }));
  return true;
}

type SmsSender = "messaging" | "verify";

export type SmsResult =
  | { ok: true; sid: string | null; sender?: SmsSender }
  | { ok: false; status: number; error: string; twilioCode?: number; moreInfo?: string };

/** What a send reads: the environment and the network (tests pass stubs).
 *  `log` takes one JSON line, never the number or the code (default: stderr). */
export type TwilioSendDeps = {
  env: (name: string) => string | undefined;
  fetch: typeof fetch;
  log?: (line: Record<string, unknown>) => void;
};

const LIVE_TWILIO: TwilioSendDeps = { env: (name) => Deno.env.get(name), fetch: (input, init) => fetch(input, init) };

const logLine = (line: Record<string, unknown>) => console.error(JSON.stringify(line));

/** Where Twilio reports each Messaging text's status (MESITA-5855). The
 *  Verify Service reports through its Event Streams sink, pointed at the
 *  same function. */
export function smsStatusCallbackUrl(supabaseUrl: string | undefined): string | null {
  const base = supabaseUrl?.trim().replace(/\/+$/, "");
  return base ? `${base}/functions/v1/webhook-twilio-sms-status` : null;
}

/** Twilio's refusal, keeping its error link: the sign-in form maps its
 *  number (packages/place-profile src/lib/phone-sign-in.ts) to words a guest
 *  can act on. */
async function twilioRefusal(r: Response, fallback: string): Promise<SmsResult> {
  const body = await r.json().catch(() => ({})) as { code?: number; message?: string; more_info?: string };
  const more = body.more_info ?? (body.code ? `https://www.twilio.com/docs/errors/${body.code}` : "");
  return {
    ok: false,
    status: r.status,
    error: `${body.message ?? fallback}${more ? ` More information: ${more}` : ""}`,
    ...(typeof body.code === "number" ? { twilioCode: body.code } : {}),
    ...(more ? { moreInfo: more } : {}),
  };
}

async function twilioPost(
  deps: TwilioSendDeps,
  url: string,
  auth: string,
  form: URLSearchParams,
  timeoutMs = 10_000,
): Promise<Response | SmsResult> {
  try {
    return await deps.fetch(url, {
      method: "POST",
      headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    return { ok: false, status: 502, error: String(err) };
  }
}

/** MESITA-6619: how long the cancel may take before the send goes ahead. */
const VERIFY_CANCEL_TIMEOUT_MS = 3_000;

/** MESITA-6619: cancels the pending Verify check for this number, so the
 *  next custom code is the one Twilio holds (Auth replaces its code on every
 *  resend). A 404 (no pending check, the usual first send) is fine. Any other
 *  answer, a timeout or a network error is logged as verify_cancel_failed
 *  and never blocks the send: the guest still gets the new code. */
async function cancelPendingVerification(deps: TwilioSendDeps, service: string, to: string, auth: string): Promise<void> {
  const url = `https://verify.twilio.com/v2/Services/${encodeURIComponent(service)}/Verifications/${encodeURIComponent(to)}`;
  const r = await twilioPost(deps, url, auth, new URLSearchParams({ Status: "canceled" }), VERIFY_CANCEL_TIMEOUT_MS);
  if (r instanceof Response && (r.ok || r.status === 404)) {
    await r.body?.cancel();
    return;
  }
  const refusal = r instanceof Response ? await twilioRefusal(r, "Twilio Verify refused the cancel") : r;
  if (refusal.ok) return;
  // Twilio's code and link only: its message can quote the guest's number.
  (deps.log ?? logLine)({
    fn: "webhook-auth-sms-send",
    outcome: "verify_cancel_failed",
    status: refusal.status,
    twilio_code: refusal.twilioCode ?? null,
    more_info: refusal.moreInfo ?? null,
  });
}

/** Sends the code Auth made: through the Verify Service when
 *  TWILIO_VERIFY_SERVICE_SID is set (a custom code, so Auth still checks
 *  it; Twilio picks the sender per country), else texted through the
 *  Messaging Service. */
export async function sendSignInSms(to: string, code: string, deps: TwilioSendDeps = LIVE_TWILIO): Promise<SmsResult> {
  const sid = deps.env("TWILIO_ACCOUNT_SID")?.trim();
  const token = deps.env("TWILIO_AUTH_TOKEN")?.trim();
  if (!sid || !token) return { ok: false, status: 500, error: "Twilio is not configured" };
  const auth = btoa(`${sid}:${token}`);

  const verifyService = deps.env("TWILIO_VERIFY_SERVICE_SID")?.trim();
  if (verifyService) {
    await cancelPendingVerification(deps, verifyService, to, auth);
    const form = new URLSearchParams({ To: to, Channel: "sms", CustomCode: code });
    const r = await twilioPost(deps, `https://verify.twilio.com/v2/Services/${encodeURIComponent(verifyService)}/Verifications`, auth, form);
    if (!(r instanceof Response)) return r;
    if (!r.ok) return twilioRefusal(r, "Twilio Verify refused the code");
    const body = await r.json().catch(() => ({})) as { sid?: string };
    return { ok: true, sid: body.sid ?? null, sender: "verify" };
  }

  const service = deps.env("TWILIO_MESSAGE_SERVICE_SID")?.trim();
  if (!service) return { ok: false, status: 500, error: "Twilio is not configured" };
  const form = new URLSearchParams({ To: to, MessagingServiceSid: service, Body: signInSmsBody(code) });
  const callback = smsStatusCallbackUrl(deps.env("SUPABASE_URL"));
  if (callback) form.set("StatusCallback", callback);
  const r = await twilioPost(deps, `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, auth, form);
  if (!(r instanceof Response)) return r;
  if (!r.ok) return twilioRefusal(r, "Twilio refused the SMS");
  const body = await r.json().catch(() => ({})) as { sid?: string };
  return { ok: true, sid: body.sid ?? null, sender: "messaging" };
}
