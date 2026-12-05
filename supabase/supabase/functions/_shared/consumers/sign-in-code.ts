// Phone sign-in by SMS (MESITA-3405). Supabase Auth makes the code and
// checks it; its Send SMS hook (webhook-auth-sms-send) hands us the code
// and we text it (MESITA-4318: the call path is gone). Pure helpers plus
// the one Twilio Messages call. MESITA-5758: each code first takes a slot of
// the per-number limit (deliverSignInCode).

import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { phoneDigits } from "../core/phone.ts";
import type { LimitKey, LimitTake } from "../core/limits.ts";

/** The Messaging Service Supabase Auth sent through before the hook. */
const DEFAULT_MESSAGING_SERVICE = "MG7e48a98519ee7d81d7cf1e49bb167b61";

/** The SMS text — the same words Auth's template used. */
export function signInSmsBody(code: string): string {
  return `Your Mesita verification code is ${code}`;
}

/** Auth hands the phone as digits ("528125680835"); the browser sends E.164.
 *  Both become "+528125680835", or null when it can't be a phone. */
export function signInPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = phoneDigits(raw);
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
}

/** Where the hook's code goes: the NEW number on a phone change
 *  (MESITA-5295: user.phone is the old one, or blank), else the account's. */
export function hookTargetPhone(payload: {
  user?: { phone?: unknown; phone_change?: unknown };
  sms?: { sms_type?: unknown };
}): string | null {
  const changing = signInPhone(payload.user?.phone_change);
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

/** The refusal's first words: web-consumer lib/phone-otp.ts matches them. */
export const SIGN_IN_LIMIT_MESSAGE = "Too many codes for this number.";

/** The sentence Auth shows on a refusal: when the window frees, in whole
 *  minutes (at least 1), from limit_take's retry_at. */
export function signInLimitMessage(retryAt: string | null, nowMs = Date.now()): string {
  const at = retryAt ? Date.parse(retryAt) : NaN;
  if (!Number.isFinite(at)) return `${SIGN_IN_LIMIT_MESSAGE} Try again in an hour.`;
  const minutes = Math.max(1, Math.ceil((at - nowMs) / 60_000));
  return `${SIGN_IN_LIMIT_MESSAGE} Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
}

export type SignInCodeDeps = {
  /** One take of SIGN_IN_LIMIT_KEY for this number (hashing is the caller's). */
  take: (phone: string) => Promise<LimitTake>;
  send: (phone: string, code: string) => Promise<SmsResult>;
  /** One JSON log line; never given the number or the code. */
  log: (line: Record<string, unknown>) => void;
  nowMs?: () => number;
};

/** The hook's answer: sent, or an error Auth shows (status rides in http_code). */
export type SignInCodeOutcome =
  | { ok: true; sid: string | null }
  | { ok: false; status: number; message: string };

/** Takes the number's slot, then texts the code. */
export async function deliverSignInCode(phone: string, code: string, deps: SignInCodeDeps): Promise<SignInCodeOutcome> {
  const fn = "webhook-auth-sms-send";
  let take: LimitTake;
  try {
    take = await deps.take(phone);
  } catch (err) {
    take = { status: "failed", error: String(err) };
  }
  if (take.status === "refused") {
    deps.log({ fn, outcome: "limit_refused", key: SIGN_IN_LIMIT_KEY, retry_at: take.retryAt });
    return { ok: false, status: 429, message: signInLimitMessage(take.retryAt, (deps.nowMs ?? Date.now)()) };
  }
  if (take.status === "failed") {
    deps.log({ fn, outcome: "limit_take_failed", key: SIGN_IN_LIMIT_KEY, error: take.error });
  }
  const sms = await deps.send(phone, code);
  if (!sms.ok) {
    deps.log({ fn, outcome: "sms_failed", error: sms.error });
    return { ok: false, status: sms.status >= 400 && sms.status < 500 ? 422 : 502, message: sms.error };
  }
  deps.log({ fn, outcome: "sent", message_sid: sms.sid });
  return { ok: true, sid: sms.sid };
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

export type SmsResult = { ok: true; sid: string | null } | { ok: false; status: number; error: string };

/** Texts the code through the Twilio Messaging Service. A refusal keeps
 *  Twilio's error link in the message: the sign-in form maps its number
 *  (web-consumer lib/phone-otp.ts) to words a guest can act on. */
export async function sendSignInSms(to: string, code: string): Promise<SmsResult> {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID")?.trim();
  const token = Deno.env.get("TWILIO_AUTH_TOKEN")?.trim();
  if (!sid || !token) return { ok: false, status: 500, error: "Twilio is not configured" };
  const service = Deno.env.get("TWILIO_MESSAGE_SERVICE_SID")?.trim() || DEFAULT_MESSAGING_SERVICE;
  const form = new URLSearchParams({ To: to, MessagingServiceSid: service, Body: signInSmsBody(code) });
  let r: Response;
  try {
    r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    return { ok: false, status: 502, error: String(err) };
  }
  const body = await r.json().catch(() => ({})) as { sid?: string; code?: number; message?: string; more_info?: string };
  if (!r.ok) {
    const more = body.more_info ?? (body.code ? `https://www.twilio.com/docs/errors/${body.code}` : "");
    return { ok: false, status: r.status, error: `${body.message ?? "Twilio refused the SMS"}${more ? ` More information: ${more}` : ""}` };
  }
  return { ok: true, sid: body.sid ?? null };
}
