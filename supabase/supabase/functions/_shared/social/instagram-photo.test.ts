import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  checkPhotoUrl,
  downloadPhoto,
  isInstagramCopy,
  isReservedAvatarName,
  photoAskWaitMinutes,
  photoCopyEnabled,
  photoState,
  photoYesAllowed,
  shouldCopyPhoto,
  sniffImage,
} from "./instagram-photo.ts";

const BASE = "https://x.supabase.co";
const UID = "00000000-0000-4000-8000-0000000a5233";
const COPY = `${BASE}/storage/v1/object/public/consumer-avatars/${UID}/instagram-photo-1.jpg`;
const UPLOAD = `${BASE}/storage/v1/object/public/consumer-avatars/${UID}/avatar-1.jpg`;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

Deno.test("the copy flag is on only for the exact string on (MESITA-5233)", () => {
  assertEquals(photoCopyEnabled(() => "on"), true);
  for (const v of ["ON", "true", "1", " on", undefined]) assertEquals(photoCopyEnabled(() => v), false);
});

Deno.test("an Instagram copy is this guest's instagram- object, any case or encoding", () => {
  assert(isInstagramCopy(COPY, UID, BASE));
  assert(isInstagramCopy(COPY.replace("instagram-", "INSTAGRAM-"), UID, BASE));
  assert(isInstagramCopy(COPY.replace("instagram-", "%69nstagram-"), UID, BASE));
  assert(!isInstagramCopy(UPLOAD, UID, BASE));
  assert(!isInstagramCopy(COPY.replace(UID, "other"), UID, BASE));
  assert(!isInstagramCopy(null, UID, BASE));
  assert(isReservedAvatarName(`${UID}/INSTAGRAM-x.jpg`));
  assert(isReservedAvatarName(`${UID}/%69nstagram-x.jpg`));
  assert(!isReservedAvatarName(`${UID}/avatar-1.jpg`));
});

Deno.test("every row of the photo state table (MESITA-5233 final contract)", () => {
  const live = { live: true, usePhoto: true, avatar: "none" as const, provedAt: null };
  assertEquals(photoState({ ...live, live: false }), "not_live");
  assertEquals(photoState({ ...live, usePhoto: false }), "off");
  assertEquals(photoState({ ...live, usePhoto: false, avatar: "instagram" }), "kept");
  assertEquals(photoState({ ...live, avatar: "upload" }), "own_photo");
  assertEquals(photoState({ ...live, avatar: "instagram" }), "copied");
  assertEquals(photoState(live), "pending");
  assertEquals(photoState({ ...live, provedAt: "2026-11-29" }), "pending");
});

Deno.test("the copy needs the flag, a proof, the yes, an adult and no upload", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  const ok = { outcome: "verified", usePhoto: true, birthYear: 1990, avatarUrl: null, uid: UID, supabaseUrl: BASE, enabled: true };
  assert(shouldCopyPhoto(ok, now));
  assert(shouldCopyPhoto({ ...ok, avatarUrl: COPY }, now));
  assert(!shouldCopyPhoto({ ...ok, enabled: false }, now));
  assert(!shouldCopyPhoto({ ...ok, outcome: "unknown" }, now));
  assert(!shouldCopyPhoto({ ...ok, usePhoto: false }, now));
  assert(!shouldCopyPhoto({ ...ok, birthYear: 2010 }, now), "a minor never gets a copy");
  assert(!shouldCopyPhoto({ ...ok, birthYear: null }, now));
  assert(!shouldCopyPhoto({ ...ok, avatarUrl: UPLOAD }, now), "an upload is never replaced");
});

Deno.test("only Meta's CDNs over https, and only real image bytes", () => {
  assert(checkPhotoUrl("https://scontent-lax3-1.cdninstagram.com/p.jpg"));
  assert(checkPhotoUrl("https://scontent.xx.fbcdn.net/p.jpg"));
  assertEquals(checkPhotoUrl("http://scontent.cdninstagram.com/p.jpg"), null);
  assertEquals(checkPhotoUrl("https://evil.example/p.jpg"), null);
  assertEquals(checkPhotoUrl("https://cdninstagram.com.evil.example/p.jpg"), null);
  assertEquals(checkPhotoUrl("not a url"), null);
  assertEquals(sniffImage(JPEG)?.ext, "jpg");
  assertEquals(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))?.ext, "png");
  assertEquals(sniffImage(new TextEncoder().encode("RIFF1234WEBPVP8 "))?.ext, "webp");
  assertEquals(sniffImage(new TextEncoder().encode("<html>")), null);
});

Deno.test("the download refuses a redirect off the allowlist, too much data and non-images", async () => {
  const redirect: typeof fetch = () =>
    Promise.resolve(new Response(null, { status: 302, headers: { location: "https://169.254.169.254/x" } }));
  assertEquals(await downloadPhoto("https://a.cdninstagram.com/p.jpg", redirect), { ok: false, reason: "bad_url" });
  const big: typeof fetch = () => Promise.resolve(new Response(new Uint8Array(64)));
  assertEquals(await downloadPhoto("https://a.cdninstagram.com/p.jpg", big, 32), { ok: false, reason: "too_large" });
  const html: typeof fetch = () => Promise.resolve(new Response("<html>"));
  assertEquals(await downloadPhoto("https://a.cdninstagram.com/p.jpg", html), { ok: false, reason: "bad_type" });
  const good: typeof fetch = () => Promise.resolve(new Response(JPEG));
  const got = await downloadPhoto("https://a.cdninstagram.com/p.jpg", good);
  assert(got.ok && got.image.contentType === "image/jpeg");
});

Deno.test("a minor's or unknown-age guest's photo yes is never allowed (both writers use this)", () => {
  const now = new Date("2026-11-29T12:00:00Z");
  assert(photoYesAllowed(1990, now));
  assert(!photoYesAllowed(2010, now));
  assert(!photoYesAllowed(2008, now), "the year alone does not prove 18");
  assert(!photoYesAllowed(null, now));
});

Deno.test("Use my Instagram photo: once an hour at most (MESITA-5342)", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  assertEquals(photoAskWaitMinutes(null, now), 0);
  assertEquals(photoAskWaitMinutes("not a date", now), 0);
  assertEquals(photoAskWaitMinutes("2026-12-01T11:00:00Z", now), 0);
  assertEquals(photoAskWaitMinutes("2026-12-01T10:00:00Z", now), 0);
  assertEquals(photoAskWaitMinutes("2026-12-01T11:59:30Z", now), 60);
  assertEquals(photoAskWaitMinutes("2026-12-01T11:30:00Z", now), 30);
});

Deno.test("Use my Instagram photo: Edition's wait replaces the hour (MESITA-6925)", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  assertEquals(photoAskWaitMinutes("2026-12-01T11:30:00Z", now, 10 * 60_000), 0);
  assertEquals(photoAskWaitMinutes("2026-12-01T11:30:00Z", now, 120 * 60_000), 90);
});
