// Supabase Edge Function — business-editor-invite
//
// MESITA-3120. The owner (or Mesita staff) invites an editor to a place by
// Google email. The invite is accepted when that email signs in to the
// Business app (business-identity-get → place_invite_accept).
//
// Body: { place_id: uuid, email: string }
// Response: { ok: true, invite: { id, email, created_at } }
//   409 already_invited · 403 owner_only

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { recordTeamChange } from "../_shared/business/team-audit.ts";
import { insertInvite } from "../_shared/business/place-invites.ts";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

serveJson("business-editor-invite", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const email = typeof bodyRes.body.email === "string" ? bodyRes.body.email.trim().toLowerCase() : "";
  if (!EMAIL.test(email) || email.length > 320) {
    return json({ ok: false, code: "bad_email", error: "Enter a valid email" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (email === user.emailLower) return json({ ok: false, code: "self", error: "You are already on this place's team" }, 400);

  const { data, error } = await insertInvite(admin, { place_id: placeId, email, invited_by: access.role === "superadmin" ? null : user.id });
  if (error) {
    if (error.code === "23505") return json({ ok: false, code: "already_invited", error: "That email is already invited" }, 409);
    return failWithRequestId("business-editor-invite", "Couldn't send the invite. Try again.", error, { step: "invite_insert" });
  }
  await recordTeamChange(admin, {
    source: "business-editor-invite",
    action: "editor_invite",
    placeId,
    actorId: user.id,
    actorRole: access.role,
    target: { email },
  });
  return json({ ok: true, invite: data });
});
