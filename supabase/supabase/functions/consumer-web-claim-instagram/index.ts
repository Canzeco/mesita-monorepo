// Supabase Edge Function — consumer-web-claim-instagram (product caller)
//
// Authenticated. The guest's own Instagram (MESITA-4858, Pato, 2026-11-24): add
// a handle now, unverified; prove it later with one DM. Nothing here looks the
// handle up, reads a photo or a follower count, or sends a message. The photo
// is a permission (MESITA-5233): `usePhoto` records the yes; the picture is
// copied only at the DM check (_shared/instagram-photo.ts).
//
// Body:
//   { action: "channel" } → { ok, channel: "dm", account, link, photoCopyLive } | { ok, channel: "off", photoCopyLive: false }
//     Whether verifying works: the Meta secrets are set (readInstagramDmConfig);
//     photoCopyLive: the DM is on and INSTAGRAM_PHOTO_COPY=on.
//   { action: "set", handle, show?, usePhoto? } → { ok, handle, shown, photo_saved? }
//     usePhoto (boolean) is the photo yes; a minor's is saved false. If the
//     handle saves but the yes does not: 200 photo_saved:false, code photo_pref_not_saved.
//     Saves the handle (a username, @username or profile URL) unverified. A
//     changed handle loses its badge, VIP check and code (DB trigger). `show`
//     shares it; a guest under 18 or with no birth year, a guest who chose
//     Private, or a handle another account verified, is saved hidden.
//   { action: "disconnect" } → { ok }  removes it, its link and badge.
//   { action: "start_dm", vipCheck } → { ok, code, handle, account, link, issuedAt, expiresAt }
//     A fresh 15-minute, single-use code tied to this guest and this handle.
//     vipCheck true = the guest allowed the follower check; only then does the
//     webhook ask Meta for the count. 409 no_handle · dm_unavailable.
//   { action: "dm_status" } → { ok, status: "pending" | "wrong_account" | "expired" | "none",
//                               handle, provedAt, vipStatus }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, jsonError, readJson, serveJson } from "../_shared/http.ts";
import { requireConsumerRequest } from "../_shared/request.ts";
import { CLAIM_CODE_TTL_MS, claimIsLive, makeClaimCode, normalizeHandle, parseUsePhoto } from "../_shared/instagram-claim.ts";
import { photoCopyEnabled, photoYesAllowed } from "../_shared/instagram-photo.ts";
import { dmLink, readInstagramDmConfig } from "../_shared/instagram-dm.ts";
import { disconnectInstagram, readInstagramStatus, readSocialStanding, writeConsumer } from "../_shared/consumer-doc.ts";
import { socialLock } from "../_shared/social-level.ts";

type Body = { action?: string; handle?: unknown; show?: unknown; usePhoto?: unknown; vipCheck?: unknown };

serveJson("consumer-web-claim-instagram", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;
  const consumerId = user.id;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const now = Date.now();

  if (body.action === "channel") {
    const dm = readInstagramDmConfig();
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
    const dm = readInstagramDmConfig();
    if (!dm) {
      return json({ ok: false, error: "Verifying isn’t available yet.", code: "dm_unavailable" }, 409);
    }
    const me = await readInstagramStatus(admin, consumerId);
    if (!me.ok) return jsonError(me.error, 500);
    if (!me.handle) return json({ ok: false, error: "Add your Instagram first.", code: "no_handle" }, 409);
    const code = makeClaimCode();
    const { error } = await admin.from("consumer_instagram_claims").upsert({
      consumer_id: consumerId,
      handle: me.handle,
      code,
      vip_check: body.vipCheck === true,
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
    return json({ ok: true, status, handle: me.handle, provedAt: me.provedAt, vipStatus: me.vipStatus });
  }

  return jsonError('action must be "channel", "set", "disconnect", "start_dm" or "dm_status"', 400);
});
