// The Connect receiver's signature gate (MESITA-3305), split out of
// connect-events.ts (MESITA-7039): Stripe's HMAC scheme and the body cap,
// shared by every Stripe receiver. The check itself is core/hmac-signature.ts,
// shared with ElevenLabs'; this file holds Stripe's scheme and tolerance, and
// the one gate the three Stripe webhooks pass an event through
// (receiveStripeEvent, MESITA-7877).

import {
  parseTimestampedSignature,
  type SignatureVerdict,
  signTimestampedPayload,
  verifyTimestampedSignature,
} from "../core/hmac-signature.ts";
import type { EventAnswer } from "./connect-event-shape.ts";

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

// ── The gate ───────────────────────────────────────────────────────────────

/** What differs between the Stripe webhooks' gates; everything else is one
 *  body. */
export type StripeEventGate<E> = {
  /** The env var the secret comes from, named in the 503 text. */
  secretName: string;
  /** The log prefix, e.g. "[platform-events]". */
  logTag: string;
  /** Whether an unset secret is logged (payouts stays silent). */
  logNotConfigured: boolean;
  /** The envelope guard. */
  isEvent: (v: unknown) => v is E;
  /** The 400 text when the envelope guard fails. */
  notEventError: string;
};

/** Everything before an event is trusted, in this order: the secret (503
 *  not_configured), the signature over the raw body (400 bad_signature |
 *  stale_event), the JSON (400), the envelope (400). Nothing is read or
 *  written until all four pass; `run` is the first thing that touches the
 *  database. Stripe retries on any answer that is not 2xx, so these codes are
 *  its retry behaviour. */
export async function receiveStripeEvent<E>(
  input: { raw: string; signature: string | null; secret: string; nowSec: number },
  gate: StripeEventGate<E>,
  run: (event: E) => Promise<EventAnswer>,
): Promise<EventAnswer> {
  if (!input.secret) {
    if (gate.logNotConfigured) console.error(`${gate.logTag} not_configured`);
    return { status: 503, body: { ok: false, code: "not_configured", error: `${gate.secretName} is not set` } };
  }
  const verdict = await verifyStripeSignature(input.raw, input.signature, input.secret, input.nowSec);
  if (!verdict.ok) {
    console.error(`${gate.logTag} ${verdict.code}`);
    return {
      status: 400,
      body: { ok: false, code: verdict.code, error: verdict.code === "stale_event" ? "Signature older than 5 minutes" : "Bad signature" },
    };
  }
  let event: unknown;
  try {
    event = JSON.parse(input.raw);
  } catch {
    return { status: 400, body: { ok: false, error: "Invalid JSON" } };
  }
  if (!gate.isEvent(event)) return { status: 400, body: { ok: false, error: gate.notEventError } };
  return await run(event);
}
