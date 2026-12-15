// The Connect receiver's signature gate (MESITA-3305), split out of
// connect-events.ts (MESITA-7039): Stripe's HMAC scheme and the body cap,
// shared by both Stripe receivers.

import { timingSafeEqual } from "../core/timing-safe-equal.ts";

const SIGNATURE_TOLERANCE_SEC = 300;
/** Stripe's events are a few KB; anything past this is not Stripe. */
export const MAX_BODY_BYTES = 64 * 1024;

// ── The signature ──────────────────────────────────────────────────────────

/** `t=...,v1=...,v1=...` → the timestamp and every v1 signature. */
export function parseSignatureHeader(header: string | null): { t: number; v1: string[] } | null {
  if (!header) return null;
  let t: number | null = null;
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\d+$/.test(v ?? "")) t = Number(v);
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v ?? "")) v1.push(v.toLowerCase());
  }
  return t === null || v1.length === 0 ? null : { t, v1 };
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Signs a raw body the way Stripe does; the tests build fixtures with it. */
export async function signPayload(secret: string, raw: string, tSec: number): Promise<string> {
  return `t=${tSec},v1=${await hmacHex(secret, `${tSec}.${raw}`)}`;
}

export type SignatureVerdict = { ok: true } | { ok: false; code: "bad_signature" | "stale_event" };

/** The gate: a malformed header or no matching v1 is bad_signature; a good
 *  signature older than the tolerance is stale_event (the body is Stripe's,
 *  but a replay this old is not trusted). */
export async function verifyStripeSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec: number = SIGNATURE_TOLERANCE_SEC,
): Promise<SignatureVerdict> {
  const parsed = parseSignatureHeader(header);
  if (!parsed) return { ok: false, code: "bad_signature" };
  const want = await hmacHex(secret, `${parsed.t}.${raw}`);
  if (!parsed.v1.some((got) => timingSafeEqual(got, want))) return { ok: false, code: "bad_signature" };
  if (Math.abs(nowSec - parsed.t) > toleranceSec) return { ok: false, code: "stale_event" };
  return { ok: true };
}
