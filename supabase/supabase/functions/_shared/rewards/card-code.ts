// The Rewards card's code: the one QR on a guest's card (MESITA-7703).
//
// `r1.<membership id>.<epoch>.<mac>`: the membership (one guest's card at one
// place), its code epoch and an HMAC-SHA-256 over both. Nothing is stored:
// the code is made again from the row whenever the card is read, so the card
// page, the picture and a wallet pass all carry the same one.
//
// It does not expire, because a wallet pass cannot rotate what it shows.
// What ends a code is the membership's `code_epoch` moving (Mesita staff, in
// SQL): every code made before stops scanning.
//
// The MAC key is REWARD_CARD_SECRET and nothing else (MESITA-7731): while it
// is not set, the doors that sign or check a code answer 503 not_ready.
// Changing it ends every code at once.
//
// One QR (Pato): the guest's Pay code is `…/pay/<token>` and this is
// `…/card/<code>`, both on Mesita Service, so one scanner reads either and
// the two can become one code later without a new address.

import { timingSafeEqual } from "../core/timing-safe-equal.ts";
import { base64Url } from "../core/link-token.ts";

export const CARD_CODE_MAX = 120;
const CODE = /^r1\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{1,9})\.([A-Za-z0-9_-]{43})$/;
const SERVICE_ORIGIN = "https://service.mesita.ai";

/** The key the codes are signed with; null while Mesita has not set it. */
export function cardCodeSecret(read: (n: string) => string | undefined = (n) => Deno.env.get(n)): string | null {
  return read("REWARD_CARD_SECRET")?.trim() || null;
}

async function mac(secret: string, text: string, purpose = "reward-card-key"): Promise<string> {
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${purpose}:${secret}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

export async function mintCardCode(secret: string, membershipId: string, epoch: number): Promise<string> {
  return `r1.${membershipId}.${epoch}.${await mac(secret, `${membershipId}:${epoch}`)}`;
}

/** The membership and epoch a code names when its MAC is ours; null otherwise.
 *  Whether that epoch is still the membership's is the caller's read. */
export async function checkCardCode(secret: string, code: unknown): Promise<{ membershipId: string; epoch: number } | null> {
  if (typeof code !== "string" || code.length > CARD_CODE_MAX) return null;
  const m = CODE.exec(code);
  if (!m) return null;
  const want = await mac(secret, `${m[1]}:${m[2]}`);
  // "007" and "7" are the same number and not the same code.
  if (String(Number(m[2])) !== m[2]) return null;
  return timingSafeEqual(m[3], want) ? { membershipId: m[1], epoch: Number(m[2]) } : null;
}

// ── The pass's token (MESITA-7706) ─────────────────────────────────────────
//
// An Apple Wallet pass of a card shows Mesita's web service a token:
// `p1.<epoch>.<mac>`, the card's code epoch and an HMAC-SHA-256 over the card
// and that epoch. Like the code it is made again from the row and never
// stored. Its key is another one, so a token is not a code and a code is not
// a token. Ending a card's code (its epoch moves) ends its passes' tokens.

const PASS_TOKEN = /^p1\.(\d{1,9})\.([A-Za-z0-9_-]{43})$/;

export async function passAuthToken(secret: string, membershipId: string, epoch: number): Promise<string> {
  return `p1.${epoch}.${await mac(secret, `${membershipId}:${epoch}`, "reward-pass-key")}`;
}

/** The epoch a token names when it is ours for THIS card; null otherwise, so
 *  one card's token opens no other card. Compared in constant time, and
 *  before any read: a forged token costs no database call. Whether that
 *  epoch is still the card's is the caller's read. */
export async function checkPassAuthToken(secret: string, membershipId: string, token: unknown): Promise<number | null> {
  if (typeof token !== "string" || token.length > 80) return null;
  const m = PASS_TOKEN.exec(token);
  if (!m || String(Number(m[1])) !== m[1]) return null;
  const want = await mac(secret, `${membershipId}:${m[1]}`, "reward-pass-key");
  return timingSafeEqual(m[2], want) ? Number(m[1]) : null;
}

/** Where the card's QR points: Mesita Service, on that card. VISIT_WEB_URL
 *  overrides the origin for a test project, as it does for the Pay QR. */
export function cardCodeUrl(code: string, read: (n: string) => string | undefined = (n) => Deno.env.get(n)): string {
  return `${(read("VISIT_WEB_URL") || SERVICE_ORIGIN).replace(/\/+$/, "")}/card/${code}`;
}

/** Where a place's printed Rewards QR points: its card page on the guest web.
 *  The place id, never the slug: a printed QR must outlive a rename. The host
 *  only forwards to mesita.ai/w/<place id> since MESITA-8195
 *  (docs/guest-web/links.md). */
export function placeCardUrl(placeId: string, read: (n: string) => string | undefined = (n) => Deno.env.get(n)): string {
  return `${(read("REWARDS_WEB_URL") || "https://rewards.mesita.ai").replace(/\/+$/, "")}/${placeId}`;
}
