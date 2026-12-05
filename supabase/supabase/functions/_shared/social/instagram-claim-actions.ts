// consumer-instagram-claim's actions (MESITA-5448): channel, set,
// disconnect, start_dm and dm_status for the signed-in guest's own Instagram.
//
// The DM proof is live only when the Meta secrets are set AND the
// instagram_verification flag is on (MESITA-5750: no account is verified in
// Genesis). Off, channel answers "off" and start_dm / dm_status answer
// dm_unavailable. Saving a handle never reads the flag.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, jsonError } from "../core/http.ts";
import type { EFEnv } from "../core/auth.ts";
import { CLAIM_CODE_TTL_MS, claimIsLive, makeClaimCode, normalizeHandle, parseUsePhoto } from "./instagram-claim.ts";
import { photoCopyEnabled, photoYesAllowed } from "./instagram-photo.ts";
import { dmLink, type InstagramDmConfig, readInstagramDmConfig } from "./instagram-dm.ts";
import { flagOn } from "../core/flags.ts";
import { disconnectInstagram, readInstagramStatus, readSocialStanding, writeConsumer } from "../consumers/consumer-doc.ts";
import { socialLock } from "./social-level.ts";

export type InstagramClaimBody = { action?: string; handle?: unknown; show?: unknown; usePhoto?: unknown };

const DM_UNAVAILABLE = { ok: false, error: "Verifying isn’t available yet.", code: "dm_unavailable" } as const;

/** The DM channel, or null while verifying is off: no Meta secrets, or the
 *  instagram_verification flag off (MESITA-5750). */
async function liveDm(
  admin: SupabaseClient,
  readDm: () => InstagramDmConfig | null,
): Promise<InstagramDmConfig | null> {
  const dm = readDm();
  if (!dm) return null;
  return (await flagOn(admin, "instagram_verification")) ? dm : null;
}

/** One action on the guest's own Instagram handle. */
export async function runInstagramClaimAction(
  ctx: { admin: SupabaseClient; env: EFEnv; consumerId: string },
  body: InstagramClaimBody,
  readDm: () => InstagramDmConfig | null = () => readInstagramDmConfig(),
): Promise<Response> {
  const { admin, env, consumerId } = ctx;
  const now = Date.now();

  if (body.action === "channel") {
    const dm = await liveDm(admin, readDm);
    return json(
      dm
        ? { ok: true, channel: "dm", account: dm.username, link: dmLink(dm.username), photoCopyLive: photoCopyEnabled() }
        : { ok: true, channel: "off", photoCopyLive: false },
    );
  }

  if (body.action === "set") {
    const handle = normalizeHandle(body.handle);
    if (!handle) {
      return json({ ok: false, error: "That isn’t an Instagram username.", code: "invalid_username" }, 400);
    }
    const usePhotoRes = parseUsePhoto(body.usePhoto);
    if (!usePhotoRes.ok) {
      return json({ ok: false, error: "usePhoto must be true or false.", code: "invalid_use_photo" }, 400);
    }
    let usePhoto = usePhotoRes.value;
    let show: boolean | null = typeof body.show === "boolean" ? body.show : null;
    if (show || usePhoto) {
      const standing = await readSocialStanding(admin, consumerId);
      if (!standing.ok) return jsonError(standing.error, 500);
      const locked = !standing.row || socialLock(standing.row.birth_year) !== null;
      if (show && (locked || standing.row?.social_private)) show = false;
      // A minor's (or unknown-age guest's) photo yes is never saved (MESITA-5233).
      if (usePhoto && !photoYesAllowed(standing.row?.birth_year)) usePhoto = false;
    }
    const { data, error } = await admin.rpc("consumer_instagram_set_handle", {
      p_consumer_id: consumerId,
      p_handle: handle,
      p_show: show,
    });
    if (error) {
      console.error("instagram_set_failed", error.message);
      return jsonError("Couldn’t save your Instagram.", 500);
    }
    // After the RPC: a new handle resets the yes (trigger), then this sets it.
    if (usePhoto !== undefined) {
      const w = await writeConsumer(admin, { mode: "update", id: consumerId, patch: { use_instagram_photo: usePhoto } });
      if (!w.ok) {
        console.error("instagram_photo_pref_failed", JSON.stringify({ consumer_id: consumerId, code: w.code ?? null }));
        return json({ ok: true, handle, shown: data === true, photo_saved: false, code: "photo_pref_not_saved" });
      }
    }
    return json({ ok: true, handle, shown: data === true, ...(usePhoto !== undefined ? { photo_saved: true } : {}) });
  }

  if (body.action === "disconnect") {
    const res = await disconnectInstagram(admin, consumerId, env.url);
    if (!res.ok) return jsonError(res.error, 500);
    return json({ ok: true });
  }

  if (body.action === "start_dm") {
    const dm = await liveDm(admin, readDm);
    if (!dm) return json(DM_UNAVAILABLE, 409);
    const me = await readInstagramStatus(admin, consumerId);
    if (!me.ok) return jsonError(me.error, 500);
    if (!me.handle) return json({ ok: false, error: "Add your Instagram first.", code: "no_handle" }, 409);
    const code = makeClaimCode();
    const { error } = await admin.from("consumer_instagram_claims").upsert({
      consumer_id: consumerId,
      handle: me.handle,
      code,
      failed_reason: null,
      created_at: new Date(now).toISOString(),
      checked_at: null,
    });
    if (error) return jsonError(error.message, 500);
    return json({
      ok: true,
      code,
      handle: me.handle,
      account: dm.username,
      link: dmLink(dm.username),
      issuedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + CLAIM_CODE_TTL_MS).toISOString(),
    });
  }

  if (body.action === "dm_status") {
    if (!(await liveDm(admin, readDm))) return json(DM_UNAVAILABLE, 409);
    const [claimRes, me] = await Promise.all([
      admin.from("consumer_instagram_claims").select("created_at, failed_reason").eq("consumer_id", consumerId)
        .maybeSingle(),
      readInstagramStatus(admin, consumerId),
    ]);
    if (claimRes.error) return jsonError(claimRes.error.message, 500);
    if (!me.ok) return jsonError(me.error, 500);
    const claim = claimRes.data;
    const status = !claim
      ? "none"
      : !claimIsLive(claim.created_at, now)
      ? "expired"
      : claim.failed_reason === "wrong_account"
      ? "wrong_account"
      : "pending";
    return json({ ok: true, status, handle: me.handle, provedAt: me.provedAt });
  }

  return jsonError('action must be "channel", "set", "disconnect", "start_dm" or "dm_status"', 400);
}
