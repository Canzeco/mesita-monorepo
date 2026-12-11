// The waiter's key (MESITA-5464): no waiter codes. The waiter scans the
// guest's live QR (or reopens a bill it started) on service.mesita.ai;
// service-sign-in answers a token `s2.<exp>.<place id>.<epoch>.<jti>.<mac>`
// for the place of that QR, good for three hours. Every waiter call carries
// it. The guest's own Pay is the check on every bill; the token only says
// which place the phone is billing for.
//
// MESITA-6209: the MAC key is SCAN_TOKEN_SECRET (the service-role key until
// that secret is set), and the token carries the place's scan epoch
// (place_scan_epochs): Mesita staff bumping it (in SQL; no app or Edge
// Function does) makes every token minted before stop working. A token of the old shape `s1.` carried no epoch and is refused.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { timingSafeEqual } from "../core/timing-safe-equal.ts";

const TOKEN_TTL_SEC = 3 * 60 * 60;
export const SCAN_TOKEN_MAX = 200;
const TOKEN = /^s2\.(\d{10})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{1,9})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The key the tokens are signed with: SCAN_TOKEN_SECRET, else the service-role key. */
export function scanTokenSecret(serviceKey: string): string {
  return Deno.env.get("SCAN_TOKEN_SECRET") || serviceKey;
}

async function mac(secret: string, text: string): Promise<string> {
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`scan-token-key:${secret}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

/** The place's current scan epoch: 0 until its owner bumps it. */
export async function readScanEpoch(admin: SupabaseClient, placeId: string): Promise<number> {
  const { data, error } = await admin.from("place_scan_epochs").select("epoch").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_scan_epochs: ${error.message}`);
  return Number((data as { epoch?: unknown } | null)?.epoch ?? 0);
}

export async function mintScanToken(secret: string, placeId: string, epoch: number, nowMs: number): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + TOKEN_TTL_SEC;
  const jti = b64url(crypto.getRandomValues(new Uint8Array(16)));
  return `s2.${exp}.${placeId}.${epoch}.${jti}.${await mac(secret, `${placeId}:${exp}:${epoch}:${jti}`)}`;
}

/** The phone's id and the epoch it was minted at when the token is live and
 *  for this place; null otherwise. Whether that epoch is still the place's
 *  is the caller's read (readScanEpoch). */
export async function checkScanToken(secret: string, placeId: string, token: unknown, nowMs: number): Promise<{ jti: string; epoch: number } | null> {
  if (typeof token !== "string" || token.length > SCAN_TOKEN_MAX) return null;
  const m = TOKEN.exec(token);
  if (!m || m[2] !== placeId) return null;
  const exp = Number(m[1]);
  const nowSec = Math.floor(nowMs / 1000);
  if (exp <= nowSec || exp > nowSec + TOKEN_TTL_SEC + 60) return null;
  const want = await mac(secret, `${placeId}:${exp}:${m[3]}:${m[4]}`);
  return timingSafeEqual(m[5], want) ? { jti: m[4], epoch: Number(m[3]) } : null;
}
