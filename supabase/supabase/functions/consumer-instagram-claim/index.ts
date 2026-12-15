// Supabase Edge Function — consumer-instagram-claim (product caller)
//
// Authenticated. The guest's own Instagram (MESITA-4858, Pato, 2026-11-24): add
// a handle now, unverified; prove it later with one DM. Nothing here looks the
// handle up, reads a photo or a follower count, or sends a message. The photo
// is a permission (MESITA-5233): `usePhoto` records the yes; the picture is
// copied only at the DM check (_shared/social/instagram-photo.ts).
//
// Body:
//   { action: "channel" } → { ok, channel: "dm", account, link, photoCopyLive } | { ok, channel: "off", photoCopyLive: false }
//     Whether verifying works: the Meta secrets are set (readInstagramDmConfig)
//     and the instagram_verification flag is on (MESITA-5750: off in Genesis,
//     no account is verified); photoCopyLive: the DM is on and INSTAGRAM_PHOTO_COPY=on.
//   { action: "set", handle, show?, usePhoto? } → { ok, handle, shown, photo_saved? }
//     usePhoto (boolean) is the photo yes; a minor's is saved false. If the
//     handle saves but the yes does not: 200 photo_saved:false, code photo_pref_not_saved.
//     400 invalid_username (not a username) · invalid_use_photo (usePhoto
//     not a boolean); 500 when the save fails.
//     Saves the handle (a username, @username or profile URL) unverified. A
//     changed handle loses its badge and code (DB trigger). `show`
//     shares it; a guest under 18 or with no birth year, a guest who chose
//     Private, or a handle another account verified, is saved hidden.
//   { action: "disconnect" } → { ok }  removes it, its link and badge.
//   { action: "start_dm" } → { ok, code, handle, account, link, issuedAt, expiresAt }
//     A fresh 15-minute, single-use code tied to this guest and this handle.
//     The webhook never asks Meta for the follower count (MESITA-5455: only
//     the deleted VIP check needed it). 409 no_handle · dm_unavailable (no
//     secrets, or the flag off: no claim row is written).
//   { action: "dm_status" } → { ok, status: "pending" | "wrong_account" | "expired" | "none",
//                               handle, provedAt }
//     409 dm_unavailable while verifying is off.
//   Any other action is 400. A read or write that fails is 500 { ok: false,
//   error }.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { type InstagramClaimBody, runInstagramClaimAction } from "../_shared/social/instagram-claim-actions.ts";

serveJson("consumer-instagram-claim", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;
  const consumerId = user.id;

  const bodyRes = await readJson<InstagramClaimBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  return await runInstagramClaimAction({ admin, env, consumerId }, body);
});
