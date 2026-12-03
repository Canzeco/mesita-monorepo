// The waiter's key (MESITA-5464): no waiter codes. The waiter scans the
// guest's live QR (or reopens a bill it started) on service.mesita.ai;
// visit-web-sign-in answers a token `s1.<exp>.<place id>.<jti>.<mac>` for the
// place of that QR, good for three hours. Every waiter call carries it. The
// guest's own Pay is the check on every bill; the token only says which place
// the phone is billing for.

import { timingSafeEqual } from "../core/timing-safe-equal.ts";

const TOKEN_TTL_SEC = 3 * 60 * 60;
export const SCAN_TOKEN_MAX = 200;
const TOKEN = /^s1\.(\d{10})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function mac(serviceKey: string, text: string): Promise<string> {
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`scan-token-key:${serviceKey}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

export async function mintScanToken(serviceKey: string, placeId: string, nowMs: number): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + TOKEN_TTL_SEC;
  const jti = b64url(crypto.getRandomValues(new Uint8Array(16)));
  return `s1.${exp}.${placeId}.${jti}.${await mac(serviceKey, `${placeId}:${exp}:${jti}`)}`;
}

/** The phone's id when the token is live and for this place; null otherwise. */
export async function checkScanToken(serviceKey: string, placeId: string, token: unknown, nowMs: number): Promise<{ jti: string } | null> {
  if (typeof token !== "string" || token.length > SCAN_TOKEN_MAX) return null;
  const m = TOKEN.exec(token);
  if (!m || m[2] !== placeId) return null;
  const exp = Number(m[1]);
  const nowSec = Math.floor(nowMs / 1000);
  if (exp <= nowSec || exp > nowSec + TOKEN_TTL_SEC + 60) return null;
  const want = await mac(serviceKey, `${placeId}:${exp}:${m[3]}`);
  return timingSafeEqual(m[4], want) ? { jti: m[3] } : null;
}
