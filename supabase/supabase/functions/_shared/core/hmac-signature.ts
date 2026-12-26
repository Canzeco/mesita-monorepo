// One HMAC-SHA256 webhook signature check (MESITA-7882). Stripe and
// ElevenLabs sign the same way, `${t}.${rawBody}` sent as
// `t=<unix secs>,<scheme>=<hex>`; only the scheme tag and the tolerance
// differ, so both are parameters here and each provider's file
// (wallet/connect-event-signature.ts, reservations/call-signature.ts) is a
// thin wrapper. Meta's untimestamped `sha256=<hex>` (social/instagram-dm.ts)
// shares only the digest.

import { timingSafeEqual } from "./timing-safe-equal.ts";

export type SignatureVerdict = { ok: true } | {
  ok: false;
  code: "bad_signature" | "stale_event";
};

/** HMAC-SHA256 of `text` under `secret`, lowercase hex. */
export async function hmacSha256Hex(
  secret: string,
  text: string,
): Promise<string> {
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

/** `t=...,<scheme>=...,<scheme>=...` → the timestamp and every signature of
 *  that scheme, lowercased. Null without a numeric `t` or a 64-hex signature;
 *  parts of any other scheme are ignored. */
export function parseTimestampedSignature(
  header: string | null,
  scheme: string,
): { t: number; signatures: string[] } | null {
  if (!header) return null;
  let t: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\d+$/.test(v ?? "")) t = Number(v);
    else if (k === scheme && /^[0-9a-f]{64}$/i.test(v ?? "")) {
      signatures.push(v.toLowerCase());
    }
  }
  return t === null || signatures.length === 0 ? null : { t, signatures };
}

/** Signs a raw body the way the provider does; the tests build fixtures with it. */
export async function signTimestampedPayload(
  secret: string,
  raw: string,
  tSec: number,
  scheme: string,
): Promise<string> {
  return `t=${tSec},${scheme}=${await hmacSha256Hex(secret, `${tSec}.${raw}`)}`;
}

/** A malformed header or no matching signature is bad_signature; a good
 *  signature further than the tolerance from now is stale_event. */
export async function verifyTimestampedSignature(
  raw: string,
  header: string | null,
  secret: string,
  nowSec: number,
  opts: { scheme: string; toleranceSec: number },
): Promise<SignatureVerdict> {
  const parsed = parseTimestampedSignature(header, opts.scheme);
  if (!parsed) return { ok: false, code: "bad_signature" };
  const want = await hmacSha256Hex(secret, `${parsed.t}.${raw}`);
  if (!parsed.signatures.some((got) => timingSafeEqual(got, want))) {
    return { ok: false, code: "bad_signature" };
  }
  // Absolute: a signature stamped in the future never expires otherwise. A
  // small skew either way is allowed by the same tolerance.
  if (Math.abs(nowSec - parsed.t) > opts.toleranceSec) {
    return { ok: false, code: "stale_event" };
  }
  return { ok: true };
}
