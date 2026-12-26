// Supabase Edge Function — business-editor-invite
//
// MESITA-3120, MESITA-6944. The owner (or Mesita staff) invites someone to a
// place's team by Google email, as an editor or a viewer, and Mesita emails
// them a link to business.mesita.ai/join/<invite id>. The invite is accepted
// when that email signs in to the Business app (business-identity-get →
// place_invite_accept), with the role the invite carries.
//
// Body: { place_id: uuid, email: string, role?: "editor" | "viewer" (default
//   editor), resend?: true (end this email's open invite first: a new 14 days
//   and a new email) }
// Response: { ok: true, invite: { id, email, role, created_at }, emailed:
//   "sent" | "skipped" | "failed" }
//   400 bad_email | bad_role | self (or place_id not a uuid, no code) ·
//   409 already_invited · 403 owner_only (an editor or viewer) · 404
//   not_found (no access to the place) · 500 with a request_id
//
// The email never fails the invite: `emailed` says what became of it, and the
// person can still join by signing in with that email.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { EMAIL_RE } from "../_shared/core/input.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { personName } from "../_shared/business/place-owners.ts";
import { recordTeamChange } from "../_shared/business/team-audit.ts";
import { INVITE_DAYS, insertInvite, revokeOpenInviteTo } from "../_shared/business/place-invites.ts";
import { sendInviteEmail } from "../_shared/business/invite-email.ts";

serveJson("business-editor-invite", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const email = typeof bodyRes.body.email === "string" ? bodyRes.body.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 320) {
    return json({ ok: false, code: "bad_email", error: "Enter a valid email" }, 400);
  }
  const role = bodyRes.body.role ?? "editor";
  if (role !== "editor" && role !== "viewer") return json({ ok: false, code: "bad_role", error: "role must be editor or viewer" }, 400);
  const resend = bodyRes.body.resend === true;

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return ownerOnly();
  if (email === user.emailLower) return json({ ok: false, code: "self", error: "You are already on this place's team" }, 400);

  if (resend) {
    const ended = await revokeOpenInviteTo(admin, placeId, email, new Date().toISOString());
    if (ended.error) return failWithRequestId("business-editor-invite", "Couldn't resend the invite. Try again.", ended.error, { step: "invite_resend" });
  }
  // "Ana Ríos", else the part of the email before the @. Read before the
  // invite is written, so nothing after it can fail.
  const inviter = (await personName(admin, user.id)) ?? (user.emailLower ?? "Mesita").split("@")[0];
  const { data, error } = await insertInvite(admin, { place_id: placeId, email, role, invited_by: access.role === "superadmin" ? null : user.id });
  if (error) {
    if (error.code === "23505") return json({ ok: false, code: "already_invited", error: "That email is already invited" }, 409);
    return failWithRequestId("business-editor-invite", "Couldn't send the invite. Try again.", error, { step: "invite_insert" });
  }
  const invite = data as { id: string; email: string; role: "editor" | "viewer"; created_at: string };

  const mailed = await sendInviteEmail(admin, {
    inviteId: invite.id,
    placeId,
    email,
    role,
    inviter,
    createdAt: invite.created_at,
    days: INVITE_DAYS,
  });

  await recordTeamChange(admin, {
    source: "business-editor-invite",
    action: resend ? "invite_resend" : "editor_invite",
    placeId,
    actorId: user.id,
    actorRole: access.role,
    target: { email, role, emailed: mailed.status },
  });
  return json({ ok: true, invite, emailed: mailed.status });
});
