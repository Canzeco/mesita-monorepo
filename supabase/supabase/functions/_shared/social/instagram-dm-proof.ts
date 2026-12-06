// One DM with a code, end to end (MESITA-2575, MESITA-4858, MESITA-5233), and
// the webhook's message loop around it (webhook-instagram-message,
// MESITA-5448). Kept out of index.ts so a test can run the whole path with fakes.
//
//   claim (code, created_at, consumer_id)
//   → consumer (use_instagram_photo, avatar_url, birth_year)
//   → Meta's User Profile API (username; profile_pic with the photo yes and
//     INSTAGRAM_PHOTO_COPY=on; never the follower count, MESITA-5455)
//   → consumer_instagram_prove → DM reply
//   → after the reply, in the background: copy the picture when allowed.
//
// The access token travels in the Authorization header, never in a URL, and
// no log line carries a URL or a raw fetch error (it could hold a secret or a
// signed CDN link).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { claimIsLive } from "./instagram-claim.ts";
import {
  codeInMessage,
  DM_REPLY,
  type DmProfile,
  inboundMessages,
  type InstagramDmConfig,
  META_GRAPH_VERSION,
  pickAccessToken,
  profileFields,
  readDmProfile,
} from "./instagram-dm.ts";
import { photoCopyEnabled, shouldCopyPhoto } from "./instagram-photo.ts";
import { storeInstagramPhoto } from "./instagram-photo-store.ts";
import { readInstagramPhotoFacts } from "../consumers/consumer-doc.ts";
import { runInBackground } from "../core/background.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { flagOn } from "../core/flags.ts";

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
  opts: { photo: boolean },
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
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      await res.body?.cancel();
      console.error("ig_reply_failed", JSON.stringify({ status: res.status }));
    }
  } catch (e) {
    console.error("ig_reply_failed", JSON.stringify({ name: errName(e) }));
  }
}

type ConsumerFacts = { use_instagram_photo: boolean; avatar_url: string | null; avatar_key: string | null; birth_year: number | null };

/** Copy Meta's picture into the guest's avatar (the shared copier,
 *  MESITA-5342). Never throws; logs a reason. */
export function copyPhoto(
  d: HandleDeps,
  consumerId: string,
  photoUrl: string,
  before: string | null,
): Promise<"copied" | "skipped"> {
  return storeInstagramPhoto(d, consumerId, photoUrl, before);
}

export async function handleDm(d: HandleDeps, senderId: string, code: string): Promise<void> {
  const { data: claim, error } = await d.admin
    .from("consumer_instagram_claims")
    .select("created_at, consumer_id")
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
    ? { use_instagram_photo: read.usePhoto, avatar_url: read.avatarUrl, avatar_key: read.avatarKey, birth_year: read.birthYear }
    : { use_instagram_photo: false, avatar_url: null, avatar_key: null, birth_year: null };
  const photo = d.copyEnabled && facts.use_instagram_photo;
  if (!d.copyEnabled && facts.use_instagram_photo) console.log("ig_photo_copy_disabled", JSON.stringify({ consumer_id: consumerId }));

  const profile = await profileOf(d, senderId, { photo });
  if (!profile) return reply(d, senderId, DM_REPLY.failed);

  const { data: proved, error: proveErr } = await d.admin.rpc("consumer_instagram_prove", {
    p_code: code,
    p_handle: profile.handle,
    // MESITA-5455: the signature keeps both; neither is read any more.
    p_followers: null,
    p_private: null,
  });
  if (proveErr) {
    console.error("ig_prove_failed", JSON.stringify({ code: proveErr.code ?? null }));
    return reply(d, senderId, DM_REPLY.failed);
  }
  const outcome = readOutcome(proved).code;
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
    avatarKey: facts.avatar_key,
    supabaseUrl: d.supabaseUrl,
    enabled: d.copyEnabled,
  }, (d.now ?? (() => new Date()))());
  if (copy && profile.photoUrl) d.background(copyPhoto(d, consumerId, profile.photoUrl, facts.avatar_url));
}

/** A signed POST's message events: the live token, then each DM that carries a
 *  code. Never throws per message; the caller answers 200 either way.
 *  While instagram_verification is off (MESITA-5750) the events are received
 *  and nothing is proved or answered: no claim is read, Meta is never asked. */
export async function receiveDms(
  admin: SupabaseClient,
  cfg: InstagramDmConfig,
  supabaseUrl: string,
  raw: string,
  opts: { fetchImpl?: typeof fetch; background?: (task: Promise<unknown>) => void } = {},
): Promise<void> {
  if (!(await flagOn(admin, "instagram_verification"))) {
    console.log("instagram_dm", JSON.stringify({ outcome: "verification_off" }));
    return;
  }
  // The refreshed token lives in Vault (MESITA-6200), its expiry in the table.
  const { data: stored, error: tokenErr } = await admin.rpc("service_instagram_token");
  if (tokenErr) console.error("ig_token_read_failed", tokenErr.message);
  const { data: expiry } = await admin.from("meta_instagram_token").select("expires_at").maybeSingle();
  const live = { ...cfg, accessToken: pickAccessToken(stored as string | null, cfg.accessToken, expiry?.expires_at) };

  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    return;
  }
  for (const m of inboundMessages(body)) {
    const code = codeInMessage(m.text);
    // A message without a code is a normal DM to Mesita: no auto-reply.
    if (!code) continue;
    try {
      await handleDm({
        admin,
        cfg: live,
        supabaseUrl,
        copyEnabled: photoCopyEnabled(),
        background: opts.background ?? runInBackground,
        fetchImpl: opts.fetchImpl,
      }, m.senderId, code);
    } catch (e) {
      // Never e.message: a fetch error can carry a URL.
      console.error("ig_dm_failed", JSON.stringify({ name: e instanceof Error ? e.name : typeof e }));
    }
  }
}
