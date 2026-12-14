// The Instagram profile picture, a permission (MESITA-5233). Pato,
// 2026-11-29: "JUST ASK FOR THE INSTAGRAM. DON'T SCRAPE ANYTHING YET … unless
// when you add the instagram, you explicitly toggle yes … that must be a
// permission."
//
// Nothing here reads Instagram on its own. The picture is copied only inside
// the DM check (webhook-instagram-message), only after it proves the
// account, only with the guest's yes (consumers.use_instagram_photo), only for
// a guest who is surely an adult, and only while INSTAGRAM_PHOTO_COPY=on. That
// flag stays off until a `decision:` records that Meta's Instagram Platform
// terms allow keeping profile_pic as the guest's avatar (docs/consumers/instagram.md).
//
// A no never takes the current picture down (MESITA-4349): turning the switch
// off only stops future copies. An Instagram copy is the object
// `consumer-avatars/<uid>/instagram-…`; clients cannot write that name.

import { socialLock } from "./social-level.ts";

export const AVATAR_BUCKET = "consumer-avatars";

/** The server flag. Only the exact string "on" turns the copy on. */
export function photoCopyEnabled(
  get: (k: string) => string | undefined = (k) => Deno.env.get(k),
): boolean {
  return get("INSTAGRAM_PHOTO_COPY") === "on";
}

function decodedLower(s: string): string {
  try {
    return decodeURIComponent(s).toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

/** Is this object name one only the server may write (an Instagram copy)? */
export function isReservedAvatarName(objectName: string): boolean {
  const last = decodedLower(objectName).split("/").pop() ?? "";
  return last.startsWith("instagram-");
}

/** Is this avatar URL this guest's Instagram copy? `uid` is the folder of
 *  the guest's auth user id; `avatarKey` (MESITA-6174) is their random
 *  folder, where new copies go. */
export function isInstagramCopy(
  url: string | null | undefined,
  uid: string,
  supabaseUrl: string,
  avatarKey?: string | null,
): boolean {
  if (!url) return false;
  const decoded = decodedLower(url);
  return [uid, avatarKey].some((folder) => {
    if (!folder) return false;
    const prefix = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${AVATAR_BUCKET}/${folder}/instagram-`;
    return decoded.startsWith(prefix.toLowerCase());
  });
}

/** The object path inside the bucket for one of our avatar URLs, else null. */
export function avatarObjectPath(url: string, supabaseUrl: string): string | null {
  const base = `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${AVATAR_BUCKET}/`;
  return url.startsWith(base) ? url.slice(base.length) : null;
}

/** What the photo switch says, server-derived (the FINAL CONTRACT). */
export type InstagramPhotoState =
  | "not_live"
  | "off"
  | "kept"
  | "own_photo"
  | "copied"
  | "pending"
  | "upload";

export type PhotoStateFacts = {
  live: boolean;
  usePhoto: boolean;
  avatar: "none" | "upload" | "instagram";
  provedAt: string | null;
};

export function photoState(f: PhotoStateFacts): InstagramPhotoState {
  if (!f.live) return "not_live";
  if (!f.usePhoto) return f.avatar === "instagram" ? "kept" : "off";
  if (f.avatar === "upload") return "own_photo";
  if (f.avatar === "instagram") return "copied";
  // Me › Instagram lets a guest start the DM check. "upload" was the
  // verified VIP's state; VIP is deleted (MESITA-5455), so it never answers.
  return "pending";
}

export type CopyFacts = {
  outcome: string;
  usePhoto: boolean;
  birthYear: number | null;
  avatarUrl: string | null;
  uid: string;
  /** The guest's random avatar folder (MESITA-6174). */
  avatarKey?: string | null;
  supabaseUrl: string;
  enabled: boolean;
};

/** May this guest say yes to the photo? Only someone surely an adult by the
 *  year alone (the privacy levels' line); a minor's yes is saved false. */
export function photoYesAllowed(birthYear: number | null | undefined, now: Date = new Date()): boolean {
  return socialLock(birthYear, now) === null;
}

/** "Use my Instagram photo" at most once an hour (MESITA-5342): the default
 *  of Edition's wait (MESITA-6925), which the save passes in. */
export const PHOTO_ASK_GAP_MS = 60 * 60 * 1000;

/** Whole minutes until the guest may say yes again; 0 = now. */
export function photoAskWaitMinutes(
  askedAt: string | null | undefined,
  now: Date = new Date(),
  gapMs: number = PHOTO_ASK_GAP_MS,
): number {
  if (!askedAt) return 0;
  const at = Date.parse(askedAt);
  if (!Number.isFinite(at)) return 0;
  const left = at + gapMs - now.getTime();
  return left > 0 ? Math.ceil(left / 60_000) : 0;
}

/** May the webhook copy the picture after this DM check? */
export function shouldCopyPhoto(f: CopyFacts, now: Date = new Date()): boolean {
  if (!f.enabled || f.outcome !== "verified" || !f.usePhoto) return false;
  if (!photoYesAllowed(f.birthYear, now)) return false;
  return !f.avatarUrl || isInstagramCopy(f.avatarUrl, f.uid, f.supabaseUrl, f.avatarKey);
}

/** Only Meta's CDNs, over https. */
export function checkPhotoUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  return host.endsWith(".cdninstagram.com") || host.endsWith(".fbcdn.net") ? u : null;
}

export type SniffedImage = { ext: "jpg" | "png" | "webp"; contentType: string };

/** The image type its first bytes show, or null. */
export function sniffImage(b: Uint8Array): SniffedImage | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    return { ext: "png", contentType: "image/png" };
  }
  if (
    b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return { ext: "webp", contentType: "image/webp" };
  }
  return null;
}

export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PHOTO_TIMEOUT_MS = 10_000;

export type DownloadResult =
  | { ok: true; bytes: Uint8Array; image: SniffedImage }
  | { ok: false; reason: "bad_url" | "timeout" | "http" | "too_large" | "bad_type"; status?: number };

/** Download Meta's picture: allowlisted host, no redirects off it, capped. */
export async function downloadPhoto(
  raw: string,
  fetchImpl: typeof fetch = fetch,
  maxBytes = PHOTO_MAX_BYTES,
  timeoutMs = PHOTO_TIMEOUT_MS,
): Promise<DownloadResult> {
  let url = checkPhotoUrl(raw);
  if (!url) return { ok: false, reason: "bad_url" };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    let res: Response | null = null;
    for (let hop = 0; hop < 3; hop++) {
      res = await fetchImpl(url.toString(), { redirect: "manual", signal: ac.signal });
      if (res.status >= 300 && res.status < 400) {
        const next = checkPhotoUrl(new URL(res.headers.get("location") ?? "", url).toString());
        await res.body?.cancel();
        if (!next) return { ok: false, reason: "bad_url" };
        url = next;
        continue;
      }
      break;
    }
    if (!res || !res.ok || !res.body) {
      await res?.body?.cancel();
      return { ok: false, reason: "http", status: res?.status };
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      bytes.set(c, at);
      at += c.length;
    }
    const image = sniffImage(bytes);
    return image ? { ok: true, bytes, image } : { ok: false, reason: "bad_type" };
  } catch (e) {
    return { ok: false, reason: e instanceof DOMException && e.name === "AbortError" ? "timeout" : "http" };
  } finally {
    clearTimeout(timer);
  }
}
