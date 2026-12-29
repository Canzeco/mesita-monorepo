// The link of a voucher bought with no account (Quick Checkout, MESITA-8110):
// its key, the paying browser's own secret, and how each is kept.
//
// The key is 32 random bytes. The database holds its hash, to find the
// voucher, and a sealed copy, to show and email the link again; Stripe and
// the logs never see it. Sealing is Mesita's one sealer for a link's key,
// under the service key. The hash is plain SHA-256: 32 random bytes cannot be
// guessed, and a hash with no server key in it means that a change of the
// service key kills no link and no paying browser, only the sealed copy.

import { newLinkToken } from "../core/link-token.ts";
import { openGiftToken as unseal, sealGiftToken as seal } from "./gift-seal.ts";

const KEY_RE = /^[A-Za-z0-9_-]{43}$/;

/** A link's key or a browser's secret: 32 bytes as base64url. */
export function isVoucherKey(v: unknown): v is string {
  return typeof v === "string" && KEY_RE.test(v);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function hashVoucherKey(key: string): Promise<string> {
  return sha256Hex(`voucher-link:${key}`);
}

/** The secret the paying browser made and keeps. Prefixed, so it can never
 *  stand in for a link's key. */
export function hashBrowserKey(key: string): Promise<string> {
  return sha256Hex(`voucher-browser:${key}`);
}

/** A new key with the two forms the database keeps. */
export async function newVoucherKey(secret: string): Promise<{ key: string; hash: string; sealed: string }> {
  const key = newLinkToken();
  return { key, hash: await hashVoucherKey(key), sealed: await seal(key, secret) };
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
