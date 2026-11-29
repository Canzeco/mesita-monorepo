// Instagram by DM (MESITA-2575): the pure half of
// meta-instagram-receive-message and the DM side of
// consumer-web-claim-instagram. The guest sends Mesita's Instagram account
// their one-time code; Meta's webhook carries the message to us with the
// sender's Instagram-scoped id (IGSID), and Meta's User Profile API returns
// the sender's username, plus the follower count only when the guest allowed
// the VIP check, plus the profile picture only with the guest's own yes and
// the server's copy flag (MESITA-5233; _shared/instagram-photo.ts). Consent exists because
// the guest wrote first; Mesita never messages anyone first.
//
// Off until every Meta secret is set (MESITA-2579): nobody can verify then.

import { numOf } from "./parse-utils.ts";
import { normalizeHandle } from "./instagram-claim.ts";
import { timingSafeEqual } from "./timing-safe-equal.ts";

/** The Graph API version the webhook calls. Bump on purpose, never `latest`. */
export const META_GRAPH_VERSION = "v25.0";

export type InstagramDmConfig = {
  appSecret: string;
  verifyToken: string;
  accessToken: string;
  /** Mesita's Instagram username, without "@": the account guests write to. */
  username: string;
};

/** The DM channel's secrets, or null while any is missing (the switch). */
export function readInstagramDmConfig(
  get: (k: string) => string | undefined = (k) => Deno.env.get(k),
): InstagramDmConfig | null {
  const appSecret = get("META_IG_APP_SECRET")?.trim();
  const verifyToken = get("META_IG_VERIFY_TOKEN")?.trim();
  const accessToken = get("META_IG_ACCESS_TOKEN")?.trim();
  const username = normalizeHandle(get("META_IG_USERNAME"));
  if (!appSecret || !verifyToken || !accessToken || !username) return null;
  return { appSecret, verifyToken, accessToken, username };
}

/** The chat link that opens a DM to Mesita's account. */
export function dmLink(username: string): string {
  return `https://ig.me/m/${username}`;
}

/** The first MESITA-XXXXXX in a message, normalized, or null. */
export function codeInMessage(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const m = text.toUpperCase().match(/MESITA\s*-\s*([A-Z0-9]{6})(?![A-Z0-9])/);
  return m ? `MESITA-${m[1]}` : null;
}

/** One inbound message from the webhook body. */
export type InboundDm = { senderId: string; text: string };

/**
 * The guest-sent text messages in a webhook body. Echoes (Mesita's own
 * replies), reactions, reads and anything without text are dropped.
 */
export function inboundMessages(body: unknown): InboundDm[] {
  const b = body as { object?: unknown; entry?: unknown };
  if (b?.object !== "instagram" || !Array.isArray(b.entry)) return [];
  const out: InboundDm[] = [];
  for (const entry of b.entry as { messaging?: unknown }[]) {
    if (!Array.isArray(entry?.messaging)) continue;
    for (const ev of entry.messaging as Record<string, unknown>[]) {
      const sender = (ev.sender as { id?: unknown } | undefined)?.id;
      const message = ev.message as
        | { text?: unknown; is_echo?: unknown }
        | undefined;
      if (typeof sender !== "string" || !message || message.is_echo === true) {
        continue;
      }
      if (typeof message.text !== "string" || !message.text.trim()) continue;
      out.push({ senderId: sender, text: message.text });
    }
  }
  return out;
}

/** The fields asked of Meta: the count only with the VIP yes, the picture only
 *  with the photo yes (and the server flag; the caller decides `photo`). */
export function profileFields(opts: { vipCheck: boolean; photo: boolean }): string {
  return ["username", ...(opts.vipCheck ? ["follower_count"] : []), ...(opts.photo ? ["profile_pic"] : [])].join(",");
}

/** What the User Profile API told us about the sender. `isPrivate` is null
 *  whenever Meta does not say: today its API has no such field, so a public
 *  account cannot be confirmed and no one is made VIP by it. `photoUrl` is
 *  Meta's expiring CDN link: downloaded once, never stored. */
export type DmProfile = {
  handle: string;
  followers: number | null;
  isPrivate: boolean | null;
  photoUrl: string | null;
};

/** The User Profile API's answer, checked; null when it has no username. */
export function readDmProfile(raw: unknown, opts: { vipCheck: boolean; photo: boolean }): DmProfile | null {
  const r = raw as Record<string, unknown> | null;
  const handle = normalizeHandle(r?.username);
  if (!handle) return null;
  const followers = opts.vipCheck ? numOf(r?.follower_count) : null;
  const pic = opts.photo && typeof r?.profile_pic === "string" ? r.profile_pic.trim() : "";
  return {
    handle,
    followers: followers != null && followers >= 0 ? Math.trunc(followers) : null,
    isPrivate: opts.vipCheck && typeof r?.is_private === "boolean" ? r.is_private : null,
    photoUrl: pic || null,
  };
}

/** Meta's GET handshake when the webhook is subscribed. */
export function verifyHandshake(
  params: URLSearchParams,
  verifyToken: string,
): string | null {
  return params.get("hub.mode") === "subscribe" &&
      params.get("hub.verify_token") === verifyToken
    ? params.get("hub.challenge")
    : null;
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Meta signs every POST: `X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of
 * the raw body with the app secret>`. Compared in constant time.
 */
export async function signatureIsValid(
  rawBody: string,
  header: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const want = hex(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)),
  );
  const got = header.slice("sha256=".length).toLowerCase();
  return timingSafeEqual(got, want);
}

/** The bot's replies. Plain, one line each. */
export const DM_REPLY = {
  verified: (handle: string) =>
    `@${handle} is verified on Mesita ✅ Head back to the app.`,
  wrongAccount:
    "This code is for a different Instagram account. Send it from that account, or change your handle in the Mesita app (Me › Instagram).",
  unknownCode:
    "That code isn't valid or has expired. Get a new one in the Mesita app (Me › Instagram).",
  failed: "Something went wrong on our side. Try sending the code again in a minute.",
} as const;

// MESITA-3037: Instagram's long-lived user token lasts 60 days. The secret
// META_IG_ACCESS_TOKEN seeds it; supabase-cron-refresh-instagram-token
// refreshes it weekly into public.meta_instagram_token, and every caller
// uses the stored one first. Without this the bot dies two months in.

/** The token to call Meta with: the refreshed one when stored, else the secret. */
export function pickAccessToken(stored: string | null | undefined, secret: string): string {
  return typeof stored === "string" && stored.trim() ? stored.trim() : secret;
}

/** Meta's refresh_access_token answer, checked; null when it holds no token. */
export function readRefreshAnswer(
  raw: unknown,
  now: number,
): { accessToken: string; expiresAt: string | null } | null {
  const r = raw as Record<string, unknown> | null;
  const token = r?.access_token;
  if (typeof token !== "string" || !token.trim()) return null;
  const secs = numOf(r?.expires_in);
  return {
    accessToken: token.trim(),
    expiresAt: secs != null && secs > 0 ? new Date(now + secs * 1000).toISOString() : null,
  };
}
