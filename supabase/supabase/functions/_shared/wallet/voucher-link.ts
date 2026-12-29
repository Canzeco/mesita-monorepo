// The link of a voucher bought with no account (Quick Checkout, MESITA-8110):
// its key, the paying browser's own secret, and how each is kept.
//
// The key is 32 random bytes. The database holds its keyed hash, to find the
// voucher, and a sealed copy, to show and email the link again; Stripe and
// the logs never see it. Hashing and sealing are Mesita's one sealer for a
// link's key, imported here under this feature's own names.

import { newLinkToken } from "../core/link-token.ts";
import { hmacGiftToken as keyedHash, openGiftToken as unseal, sealGiftToken as seal } from "./gift-seal.ts";

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

/** A link's key or a browser's secret: 32 bytes as base64url. */
export function isVoucherKey(v: unknown): v is string {
  return typeof v === "string" && KEY_RE.test(v);
}

export function hashVoucherKey(key: string, secret: string): Promise<string> {
  return keyedHash(`voucher-link:${key}`, secret);
}

/** The secret the paying browser made and keeps. Prefixed, so it can never
 *  stand in for a link's key. */
export function hashBrowserKey(key: string, secret: string): Promise<string> {
  return keyedHash(`browser:${key}`, secret);
}

/** A new key with the two forms the database keeps. */
export async function newVoucherKey(secret: string): Promise<{ key: string; hash: string; sealed: string }> {
  const key = newLinkToken();
  return { key, hash: await hashVoucherKey(key, secret), sealed: await seal(key, secret) };
}

/** The key back from its sealed copy, or null when it cannot be opened. */
export function openVoucherKey(sealed: string | null | undefined, secret: string): Promise<string | null> {
  return unseal(sealed, secret);
}

export function voucherLinkUrl(key: string): string {
  return `https://mesita.ai/v/${key}`;
}

/** "ana@gmail.com" as "a***@g***.com": enough to see a typo, not enough to
 *  read the address. */
export function maskEmail(email: string | null | undefined): string | null {
  const m = /^([^@]+)@([^@]+)$/.exec(email ?? "");
  if (!m) return null;
  const dot = m[2].lastIndexOf(".");
  return `${m[1][0]}***@${m[2][0]}***${dot > 0 ? m[2].slice(dot) : ""}`;
}
