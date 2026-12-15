// The ElevenLabs webhook signature (MESITA-3618): parse, verify and, for the
// tests, sign. call-webhook.ts checks it before any outcome is applied
// (reservation-call-outcome.ts).

import { timingSafeEqual } from "../core/timing-safe-equal.ts";

// ── The signature ──────────────────────────────────────────────────────────

/** ElevenLabs signs `${t}.${rawBody}` (HMAC-SHA256, hex) and sends
 *  `ElevenLabs-Signature: t=<unix secs>,v0=<hex>`. Their own examples reject
 *  a timestamp older than 30 minutes. */
const SIGNATURE_TOLERANCE_SEC = 30 * 60;

export type SignatureVerdict = { ok: true } | {
  ok: false;
  code: "bad_signature" | "stale_event";
};

export function parseElevenSignature(
  header: string | null,
): { t: number; v0: string[] } | null {
  if (!header) return null;
  let t: number | null = null;
  const v0: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\d+$/.test(v ?? "")) t = Number(v);
    else if (k === "v0" && /^[0-9a-f]{64}$/i.test(v ?? "")) {
      v0.push(v.toLowerCase());
    }
  }
  return t === null || v0.length === 0 ? null : { t, v0 };
}

async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Signs a raw body the way ElevenLabs does; the tests build fixtures with it. */
export async function signElevenPayload(
  secret: string,
  raw: string,
  tSec: number,
): Promise<string> {
  return `t=${tSec},v0=${await hmacHex(secret, `${tSec}.${raw}`)}`;
}

/** A malformed header or no matching v0 is bad_signature; a good signature
 *  older than the tolerance is stale_event. */
export async function verifyElevenSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  toleranceSec: number = SIGNATURE_TOLERANCE_SEC,
): Promise<SignatureVerdict> {
  const parsed = parseElevenSignature(header);
  if (!parsed) return { ok: false, code: "bad_signature" };
  const want = await hmacHex(secret, `${parsed.t}.${raw}`);
  if (!parsed.v0.some((got) => timingSafeEqual(got, want))) {
    return { ok: false, code: "bad_signature" };
  }
  // Absolute: a signature stamped in the future never expires otherwise. A
  // small skew either way is allowed by the same tolerance.
  if (Math.abs(nowSec - parsed.t) > toleranceSec) {
    return { ok: false, code: "stale_event" };
  }
  return { ok: true };
}
