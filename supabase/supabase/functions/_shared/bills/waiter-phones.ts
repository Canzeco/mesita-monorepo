// The place's waiter phones (MESITA-6780). A waiter has no account, so the
// waiter's side proves it belongs to the place by the phone it runs on: the
// owner pairs each waiter phone once from Business, and service-sign-in
// answers a scan token only to a call that carries a live phone key of the
// QR's place. A guest holding only their own QR (and no paired phone) never
// gets a waiter's key, so they cannot open, send or Receive their own bill.
//
// The pairing QR is `p1.<exp>.<place id>.<jti>.<mac>`, good for 15 minutes,
// signed with the scan-token secret under its own prefix. It pairs one phone
// once: the jti is unique on place_waiter_phones. The phone keeps a random
// key (32 bytes, base64url); only its SHA-256 is stored. Removing a phone
// stamps removed_at and bumps the place's scan epoch, so the token it holds
// dies too; the other phones sign in again silently on their next call.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { PROOF_ORIGIN } from "./proof.ts";

export const PAIR_TTL_SEC = 15 * 60;
/** A place keeps at most this many live waiter phones. */
export const WAITER_PHONES_MAX = 50;
/** A sign-in carries at most this many phone keys (one per place the phone is paired with). */
export const PHONE_KEYS_MAX = 20;
export const PHONE_LABEL_MAX = 40;

const PAIR = /^p1\.(\d{10})\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/;
const PHONE_KEY = /^[A-Za-z0-9_-]{43}$/;

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

async function mac(secret: string, text: string): Promise<string> {
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`waiter-pair-key:${secret}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

export async function mintPairToken(secret: string, placeId: string, nowMs: number): Promise<{ token: string; expiresAt: string }> {
  const exp = Math.floor(nowMs / 1000) + PAIR_TTL_SEC;
  const jti = b64url(crypto.getRandomValues(new Uint8Array(16)));
  return { token: `p1.${exp}.${placeId}.${jti}.${await mac(secret, `${placeId}:${exp}:${jti}`)}`, expiresAt: new Date(exp * 1000).toISOString() };
}

/** The place and the pairing's id when the token is signed and live; null otherwise. */
export async function checkPairToken(secret: string, token: unknown, nowMs: number): Promise<{ placeId: string; jti: string } | null> {
  if (typeof token !== "string" || token.length > 200) return null;
  const m = PAIR.exec(token);
  if (!m) return null;
  const exp = Number(m[1]);
  const nowSec = Math.floor(nowMs / 1000);
  if (exp <= nowSec || exp > nowSec + PAIR_TTL_SEC + 60) return null;
  const want = await mac(secret, `${m[2]}:${exp}:${m[3]}`);
  return timingSafeEqual(m[4], want) ? { placeId: m[2], jti: m[3] } : null;
}

/** Where the waiter phone opens the pairing: service.mesita.ai/pair/<token>. */
export function pairUrl(token: string, read: (n: string) => string | undefined = (n) => Deno.env.get(n)): string {
  const origin = (read("VISIT_WEB_URL") ?? "").trim().replace(/\/+$/, "") || PROOF_ORIGIN;
  return `${origin}/pair/${token}`;
}

export function mintPhoneKey(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashPhoneKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`waiter-phone:${key}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The phone keys a sign-in carries: well-shaped, deduplicated, at most PHONE_KEYS_MAX. */
export function readPhoneKeys(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((k): k is string => typeof k === "string" && PHONE_KEY.test(k)))].slice(0, PHONE_KEYS_MAX);
}

/** A label the phone sent, trimmed and capped; "Waiter phone" when blank. */
export function readPhoneLabel(v: unknown): string {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, PHONE_LABEL_MAX) : "";
  return s || "Waiter phone";
}

/** The id of the live waiter phone of `placeId` among `keys`, or null: pair_needed.
 *  Stamps last_seen_at on a match (best effort). */
export async function pairedPhone(admin: SupabaseClient, placeId: string, keys: string[], now: string): Promise<string | null> {
  if (!keys.length) return null;
  const hashes = await Promise.all(keys.map(hashPhoneKey));
  const { data, error } = await admin.from("place_waiter_phones").select("id").eq("place_id", placeId)
    .in("key_hash", hashes).is("removed_at", null).limit(1);
  if (error) throw new Error(`place_waiter_phones: ${error.message}`);
  const id = (Array.isArray(data) ? data[0] as { id?: unknown } | undefined : undefined)?.id;
  if (typeof id !== "string") return null;
  const seen = await admin.from("place_waiter_phones").update({ last_seen_at: now }).eq("id", id);
  if (seen.error) console.error("[waiter-phones] last_seen_at not stamped:", seen.error.message);
  return id;
}

export type WaiterPhone = { id: string; label: string; paired_at: string; last_seen_at: string | null };

export async function listWaiterPhones(admin: SupabaseClient, placeId: string): Promise<WaiterPhone[]> {
  const { data, error } = await admin.from("place_waiter_phones").select("id, label, paired_at, last_seen_at")
    .eq("place_id", placeId).is("removed_at", null).order("paired_at", { ascending: true });
  if (error) throw new Error(`place_waiter_phones: ${error.message}`);
  return (data ?? []) as WaiterPhone[];
}

/** Pairs a phone: one row, its key hashed. "already_used" when the pairing QR paired a phone before. */
export async function insertWaiterPhone(
  admin: SupabaseClient,
  row: { placeId: string; keyHash: string; jti: string; label: string },
): Promise<"ok" | "already_used"> {
  const ins = await admin.from("place_waiter_phones").insert({ place_id: row.placeId, key_hash: row.keyHash, pair_jti: row.jti, label: row.label });
  if (ins.error?.code === "23505") return "already_used";
  if (ins.error) throw new Error(`place_waiter_phones: ${ins.error.message}`);
  return "ok";
}

/** Removes a live phone of the place; false when there is none. */
export async function removeWaiterPhone(admin: SupabaseClient, placeId: string, phoneId: string, by: string): Promise<boolean> {
  const { data, error } = await admin.from("place_waiter_phones").update({ removed_at: new Date().toISOString(), removed_by: by })
    .eq("id", phoneId).eq("place_id", placeId).is("removed_at", null).select("id");
  if (error) throw new Error(`place_waiter_phones: ${error.message}`);
  return (data?.length ?? 0) > 0;
}
