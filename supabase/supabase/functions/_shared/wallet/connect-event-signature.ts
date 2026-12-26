// The Connect receiver's signature gate (MESITA-3305), split out of
// connect-events.ts (MESITA-7039): Stripe's HMAC scheme and the body cap,
// shared by both Stripe receivers. The check itself is core/hmac-signature.ts,
// shared with ElevenLabs'; this file holds Stripe's scheme and tolerance.

import {
  parseTimestampedSignature,
  type SignatureVerdict,
  signTimestampedPayload,
  verifyTimestampedSignature,
} from "../core/hmac-signature.ts";

export type { SignatureVerdict };

const SIGNATURE_SCHEME = "v1";
const SIGNATURE_TOLERANCE_SEC = 300;
/** Stripe's events are a few KB; anything past this is not Stripe. */
export const MAX_BODY_BYTES = 64 * 1024;

// ── The signature ──────────────────────────────────────────────────────────

/** `t=...,v1=...,v1=...` → the timestamp and every v1 signature. */
export function parseSignatureHeader(header: string | null): { t: number; v1: string[] } | null {
  const parsed = parseTimestampedSignature(header, SIGNATURE_SCHEME);
  return parsed ? { t: parsed.t, v1: parsed.signatures } : null;
}

/** Signs a raw body the way Stripe does; the tests build fixtures with it. */
export function signPayload(secret: string, raw: string, tSec: number): Promise<string> {
  return signTimestampedPayload(secret, raw, tSec, SIGNATURE_SCHEME);
}

/** The gate: a malformed header or no matching v1 is bad_signature; a good
 *  signature older than the tolerance is stale_event (the body is Stripe's,
 *  but a replay this old is not trusted). */
export function verifyStripeSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec: number = SIGNATURE_TOLERANCE_SEC,
): Promise<SignatureVerdict> {
  return verifyTimestampedSignature(raw, header, secret, nowSec, { scheme: SIGNATURE_SCHEME, toleranceSec });
}
