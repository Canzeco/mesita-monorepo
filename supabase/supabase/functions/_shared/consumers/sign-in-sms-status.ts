// MESITA-5855: what Twilio reports about a sign-in text, read into one
// status per SID for public.sign_in_sms_deliveries. Two shapes reach
// webhook-twilio-sms-status:
//
//   · a Messaging status callback (form-encoded: MessageSid, MessageStatus,
//     ErrorCode), set per text by the hook's Messaging Service send;
//   · a Verify Events batch from Twilio Event Streams (a JSON array of
//     CloudEvents com.twilio.accountsecurity.verify.message.*, data:
//     verification_sid, message_status, error_code), from the sink MESITA-5913
//     points here when it switches Verify on.
//
// Both are signed with X-Twilio-Signature: base64 HMAC-SHA1, keyed by the
// account's auth token, of the full URL Twilio called, plus for a form body
// every parameter name and value sorted by name. A JSON body is signed by
// the URL alone, which carries bodySHA256 (the body's hex SHA-256).
//
// Only the SID, status and error number are kept; the number in "To" never
// leaves this file.

import { timingSafeEqual } from "../core/timing-safe-equal.ts";

export type DeliveryStatus = "queued" | "sending" | "sent" | "delivered" | "undelivered" | "failed";

/** One status Twilio reported for one sign-in text. */
export type DeliveryUpdate = { sid: string; status: DeliveryStatus; errorCode: string | null };

const SID_RE = /^(SM|MM|VE)[0-9a-f]{32}$/;

/** Twilio's word for a text's state, as the table keeps it; null for a state
 *  that says nothing about delivery (accepted, scheduled, read, canceled…). */
export function deliveryStatus(raw: unknown): DeliveryStatus | null {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return s === "queued" || s === "sending" || s === "sent" || s === "delivered" || s === "undelivered" || s === "failed"
    ? s
    : null;
}

function errorNumber(raw: unknown): string | null {
  const s = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  return /^[0-9]{1,6}$/.test(s) && s !== "0" ? s : null;
}

function update(sid: unknown, status: unknown, error: unknown): DeliveryUpdate | null {
  const s = typeof sid === "string" ? sid.trim() : "";
  const st = deliveryStatus(status);
  return SID_RE.test(s) && st ? { sid: s, status: st, errorCode: errorNumber(error) } : null;
}

/** A Messaging status callback's one update, or none. */
export function messagingUpdates(form: URLSearchParams): DeliveryUpdate[] {
  const u = update(form.get("MessageSid") ?? form.get("SmsSid"), form.get("MessageStatus") ?? form.get("SmsStatus"), form.get("ErrorCode"));
  return u ? [u] : [];
}

const VERIFY_MESSAGE_EVENT = "com.twilio.accountsecurity.verify.message.";

/** A Verify Events batch's updates: message status events only. */
export function verifyEventUpdates(body: unknown): DeliveryUpdate[] {
  const events = Array.isArray(body) ? body : [body];
  const out: DeliveryUpdate[] = [];
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    const ev = e as { type?: unknown; data?: unknown };
    if (typeof ev.type !== "string" || !ev.type.startsWith(VERIFY_MESSAGE_EVENT)) continue;
    let data = ev.data;
    if (typeof data === "string") {
      try {
        data = JSON.parse(data);
      } catch {
        continue;
      }
    }
    if (!data || typeof data !== "object") continue;
    const d = data as { verification_sid?: unknown; message_status?: unknown; error_code?: unknown };
    const u = update(d.verification_sid, d.message_status, d.error_code);
    if (u) out.push(u);
  }
  return out;
}

async function hmacSha1B64(key: string, text: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(mac)));
}

async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The signature Twilio puts on a request to `url` with this form body
 *  (null for a JSON body, signed by the URL alone). */
export function twilioSignature(authToken: string, url: string, form: URLSearchParams | null): Promise<string> {
  let text = url;
  if (form) {
    const pairs = [...form.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    for (const [k, v] of pairs) text += k + v;
  }
  return hmacSha1B64(authToken, text);
}

/** Checks X-Twilio-Signature on a request Twilio made to `url` (the public
 *  URL with Twilio's query string). A JSON body must also match the URL's
 *  bodySHA256. */
export async function verifyTwilioRequest(
  authToken: string,
  url: string,
  signature: string | null,
  raw: string,
  isForm: boolean,
): Promise<boolean> {
  if (!authToken || !signature) return false;
  if (isForm) {
    return timingSafeEqual(signature, await twilioSignature(authToken, url, new URLSearchParams(raw)));
  }
  let bodyHash: string | null;
  try {
    bodyHash = new URL(url).searchParams.get("bodySHA256");
  } catch {
    return false;
  }
  if (!bodyHash || !timingSafeEqual(bodyHash.toLowerCase(), await sha256Hex(raw))) return false;
  return timingSafeEqual(signature, await twilioSignature(authToken, url, null));
}
