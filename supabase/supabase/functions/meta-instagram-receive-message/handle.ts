// One DM with a code, end to end (MESITA-2575, MESITA-4858, MESITA-5233).
// Split from index.ts so a test can run the whole path with fakes.
//
//   claim (code, vip_check, created_at, consumer_id)
//   → consumer (use_instagram_photo, avatar_url, birth_year)
//   → Meta's User Profile API (username; follower_count with the VIP yes;
//     profile_pic with the photo yes and INSTAGRAM_PHOTO_COPY=on)
//   → consumer_instagram_prove → DM reply
//   → after the reply, in the background: copy the picture when allowed.
//
// The access token travels in the Authorization header, never in a URL, and
// no log line carries a URL or a raw fetch error (it could hold a secret or a
// signed CDN link).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { claimIsLive } from "../_shared/instagram-claim.ts";
import {
  DM_REPLY,
  type DmProfile,
  type InstagramDmConfig,
  META_GRAPH_VERSION,
  profileFields,
  readDmProfile,
} from "../_shared/instagram-dm.ts";
import {
  AVATAR_BUCKET,
  avatarObjectPath,
  downloadPhoto,
  isInstagramCopy,
  shouldCopyPhoto,
} from "../_shared/instagram-photo.ts";
import { readInstagramPhotoFacts, writeConsumer } from "../_shared/consumer-doc.ts";
import { PHOTO_WIDTHS, savePhotoSizes, sizePath } from "../_shared/photo-sizes.ts";

const GRAPH = `https://graph.instagram.com/${META_GRAPH_VERSION}`;
const PROFILE_TIMEOUT_MS = 10_000;

export type HandleDeps = {
  admin: SupabaseClient;
  cfg: InstagramDmConfig;
  supabaseUrl: string;
  copyEnabled: boolean;
  fetchImpl?: typeof fetch;
  /** Where the background copy goes (runInBackground in production). */
  background: (task: Promise<unknown>) => void;
  /** Saves the three sizes; savePhotoSizes in production. */
  saveSizes?: (admin: SupabaseClient, url: string, bucket: string, path: string) => Promise<unknown>;
  now?: () => Date;
};

function errName(e: unknown): string {
  return e instanceof Error ? e.name : typeof e;
}

async function profileOf(
  d: HandleDeps,
  igsid: string,
  opts: { vipCheck: boolean; photo: boolean },
): Promise<DmProfile | null> {
  const f = d.fetchImpl ?? fetch;
  try {
    const res = await f(`${GRAPH}/${encodeURIComponent(igsid)}?fields=${profileFields(opts)}`, {
      headers: { Authorization: `Bearer ${d.cfg.accessToken}` },
      signal: AbortSignal.timeout(PROFILE_TIMEOUT_MS),
    });
    if (!res.ok) {
      await res.body?.cancel();
      console.error("ig_profile_failed", JSON.stringify({ status: res.status }));
      return null;
    }
    return readDmProfile(await res.json(), opts);
  } catch (e) {
    console.error("ig_profile_failed", JSON.stringify({ name: errName(e) }));
    return null;
  }
}

async function reply(d: HandleDeps, igsid: string, message: string): Promise<void> {
  const f = d.fetchImpl ?? fetch;
  try {
    const res = await f(`${GRAPH}/me/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${d.cfg.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: igsid }, message: { text: message } }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      console.error("ig_reply_failed", JSON.stringify({ status: res.status }));
    }
  } catch (e) {
    console.error("ig_reply_failed", JSON.stringify({ name: errName(e) }));
  }
}

type ConsumerFacts = { use_instagram_photo: boolean; avatar_url: string | null; birth_year: number | null };

/** Copy Meta's picture into the guest's avatar. Never throws; logs a reason. */
export async function copyPhoto(
  d: HandleDeps,
  consumerId: string,
  photoUrl: string,
  before: string | null,
): Promise<"copied" | "skipped"> {
  const fail = (reason: string, extra: Record<string, unknown> = {}) => {
    const line = JSON.stringify({ reason, consumer_id: consumerId, ...extra });
    if (reason === "race_lost") console.log("ig_photo_copy_failed", line);
    else console.error("ig_photo_copy_failed", line);
    return "skipped" as const;
  };
  const got = await downloadPhoto(photoUrl, d.fetchImpl ?? fetch);
  if (!got.ok) return fail(got.reason, got.status ? { http_status: got.status } : {});
  const now = (d.now ?? (() => new Date()))();
  const path = `${consumerId}/instagram-photo-${now.getTime()}.${got.image.ext}`;
  const storage = d.admin.storage.from(AVATAR_BUCKET);
  const up = await storage.upload(path, got.bytes, { contentType: got.image.contentType, upsert: false });
  if (up.error) return fail("upload", { bytes: got.bytes.length });
  const base = d.supabaseUrl.replace(/\/+$/, "");
  const url = `${base}/storage/v1/object/public/${AVATAR_BUCKET}/${path}`;
  const written = await writeConsumer(d.admin, {
    mode: "update",
    id: consumerId,
    patch: { avatar_url: url },
    match: { avatar_url: before, use_instagram_photo: true },
  });
  if (!written.ok || written.count !== 1) {
    const rm = await storage.remove([path]);
    if (rm.error) console.error("ig_photo_copy_failed", JSON.stringify({ reason: "cleanup", consumer_id: consumerId, orphan_path: path }));
    return fail(written.ok ? "race_lost" : "upload");
  }
  try {
    await (d.saveSizes ?? savePhotoSizes)(d.admin, d.supabaseUrl, AVATAR_BUCKET, path);
  } catch {
    fail("sizes");
  }
  const old = before && isInstagramCopy(before, consumerId, d.supabaseUrl) ? avatarObjectPath(before, d.supabaseUrl) : null;
  if (old) {
    const rm = await storage.remove([old, ...PHOTO_WIDTHS.map((w) => sizePath(old, w))]);
    if (rm.error) console.error("ig_photo_copy_failed", JSON.stringify({ reason: "cleanup", consumer_id: consumerId, orphan_path: old }));
  }
  console.log("ig_photo_copied", JSON.stringify({ consumer_id: consumerId, bytes: got.bytes.length }));
  return "copied";
}

export async function handleDm(d: HandleDeps, senderId: string, code: string): Promise<void> {
  const { data: claim, error } = await d.admin
    .from("consumer_instagram_claims")
    .select("vip_check, created_at, consumer_id")
    .eq("code", code)
    .maybeSingle();
  if (error) {
    console.error("ig_claim_read_failed", JSON.stringify({ code: error.code ?? null }));
    return reply(d, senderId, DM_REPLY.failed);
  }
  if (!claim || !claimIsLive(claim.created_at, Date.now())) {
    return reply(d, senderId, DM_REPLY.unknownCode);
  }
  const consumerId = claim.consumer_id as string;
  const read = await readInstagramPhotoFacts(d.admin, consumerId);
  // A failed read never blocks the proof: it only means no photo this time.
  if (!read.ok) console.error("ig_photo_facts_failed", JSON.stringify({ consumer_id: consumerId }));
  const facts: ConsumerFacts = read.ok
    ? { use_instagram_photo: read.usePhoto, avatar_url: read.avatarUrl, birth_year: read.birthYear }
    : { use_instagram_photo: false, avatar_url: null, birth_year: null };
  const photo = d.copyEnabled && facts.use_instagram_photo;
  if (!d.copyEnabled && facts.use_instagram_photo) console.log("ig_photo_copy_disabled", JSON.stringify({ consumer_id: consumerId }));
  const vipCheck = claim.vip_check === true;

  const profile = await profileOf(d, senderId, { vipCheck, photo }) ??
    // The count can be what Meta refused: ownership still stands alone.
    (vipCheck ? await profileOf(d, senderId, { vipCheck: false, photo }) : null);
  if (!profile) return reply(d, senderId, DM_REPLY.failed);

  const { data: outcome, error: proveErr } = await d.admin.rpc("consumer_instagram_prove", {
    p_code: code,
    p_handle: profile.handle,
    p_followers: profile.followers,
    p_private: profile.isPrivate,
  });
  if (proveErr) {
    console.error("ig_prove_failed", JSON.stringify({ code: proveErr.code ?? null }));
    return reply(d, senderId, DM_REPLY.failed);
  }
  console.log("instagram_dm", JSON.stringify({ outcome }));
  if (outcome === "verified") await reply(d, senderId, DM_REPLY.verified(profile.handle));
  else if (outcome === "wrong_account") await reply(d, senderId, DM_REPLY.wrongAccount);
  else await reply(d, senderId, DM_REPLY.unknownCode);

  const copy = profile.photoUrl && shouldCopyPhoto({
    outcome: String(outcome),
    usePhoto: facts.use_instagram_photo,
    birthYear: facts.birth_year,
    avatarUrl: facts.avatar_url,
    uid: consumerId,
    supabaseUrl: d.supabaseUrl,
    enabled: d.copyEnabled,
  }, (d.now ?? (() => new Date()))());
  if (copy && profile.photoUrl) d.background(copyPhoto(d, consumerId, profile.photoUrl, facts.avatar_url));
}
