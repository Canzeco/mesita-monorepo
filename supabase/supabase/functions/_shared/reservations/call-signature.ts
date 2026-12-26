// The ElevenLabs webhook signature (MESITA-3618): parse, verify and, for the
// tests, sign. call-webhook.ts checks it before any outcome is applied
// (reservation-call-outcome.ts). The check itself is core/hmac-signature.ts,
// shared with Stripe's; this file holds ElevenLabs' scheme and tolerance.

import {
  parseTimestampedSignature,
  type SignatureVerdict,
  signTimestampedPayload,
  verifyTimestampedSignature,
} from "../core/hmac-signature.ts";

export type { SignatureVerdict };

// ── The signature ──────────────────────────────────────────────────────────

/** ElevenLabs signs `${t}.${rawBody}` (HMAC-SHA256, hex) and sends
 *  `ElevenLabs-Signature: t=<unix secs>,v0=<hex>`. Their own examples reject
 *  a timestamp older than 30 minutes. */
const SIGNATURE_SCHEME = "v0";
const SIGNATURE_TOLERANCE_SEC = 30 * 60;

export function parseElevenSignature(
  header: string | null,
): { t: number; v0: string[] } | null {
  const parsed = parseTimestampedSignature(header, SIGNATURE_SCHEME);
  return parsed ? { t: parsed.t, v0: parsed.signatures } : null;
}

/** Signs a raw body the way ElevenLabs does; the tests build fixtures with it. */
export function signElevenPayload(
  secret: string,
  raw: string,
  tSec: number,
): Promise<string> {
  return signTimestampedPayload(secret, raw, tSec, SIGNATURE_SCHEME);
}

/** A malformed header or no matching v0 is bad_signature; a good signature
 *  older than the tolerance is stale_event. */
export function verifyElevenSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec: number = SIGNATURE_TOLERANCE_SEC,
): Promise<SignatureVerdict> {
  return verifyTimestampedSignature(raw, header, secret, nowSec, {
    scheme: SIGNATURE_SCHEME,
    toleranceSec,
  });
}
