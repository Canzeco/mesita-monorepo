// The work of business-organization-team-set (MESITA-7443): the body, its checks and
// answers are in that function's header.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { failWithRequestId, json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { canManage, ownerOnly, personName } from "./place-access.ts";
import { openInvites, organizationPage, organizationPlaceIds, organizationRole, readOrganization } from "./organizations.ts";
import { INVITE_DAYS, insertInvite, revokeOpenInviteTo } from "./place-invites.ts";
import { sendJoinAcceptedEmail } from "./organization-emails.ts";
import { sendInviteEmail } from "./invite-email.ts";
import { readOutcome } from "../core/rpc-outcome.ts";
import { recordOrganizationChange } from "./team-audit.ts";

const FN = "business-organization-team-set";
const FAILED = "Couldn't change the team. Try again.";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REFUSED: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: "Member not found" },
  cannot_change_owner: { status: 409, error: "The owner can't be changed here" },
  changed: { status: 409, error: "The places changed. Reload and try again." },
};

/** The owner lets in, or turns down, someone who proved they run a place
 *  that already has an owner (MESITA-7447). */
async function answerJoin({ admin, user }: { admin: SupabaseClient; user: AuthedUser }, body: Record<string, unknown>): Promise<Response> {
  const { organization_id: id, request_id: requestId, role, action } = body;
  if (!isUuid(id) || !isUuid(requestId)) return json({ ok: false, error: "organization_id and request_id must be uuids" }, 400);
  const accept = action === "accept";
  if (accept && role !== "editor" && role !== "viewer") return json({ ok: false, code: "bad_role", error: "role must be editor or viewer" }, 400);
  try {
    const [organization, placeIds] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const myRole = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !myRole) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    if (!canManage(myRole)) return ownerOnly("Only the organization's owner can do this");
    const { data, error } = await admin.rpc("organization_join_decide", {
      p_organization_id: id,
      p_request_id: requestId,
      p_role: accept ? role : null,
      p_actor: user.id,
      p_by: user.emailLower ?? user.id,
    });
    if (error) return failWithRequestId(FN, FAILED, error, { step: "join_decide" });
    const outcome = readOutcome(data);
    if (!outcome.ok) {
      return outcome.code === "not_found"
        ? json({ ok: false, code: "not_found", error: "This request was already answered or has ended" }, 404)
        : json({ ok: false, code: outcome.code, error: REFUSED.changed.error }, 409);
    }
    const consumerId = (data as { consumer_id: string }).consumer_id;
    await recordOrganizationChange(admin, {
      source: FN, action: accept ? "organization_join_accept" : "organization_join_decline", actorId: user.id, organizationId: id,
      target: { request_id: requestId, consumer_id: consumerId, role: accept ? role : null },
    });
    if (accept) await sendJoinAcceptedEmail(admin, { requestId, consumerId, organization: organization.name, placeId: placeIds[0] });
    return json({ ok: true });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}

/** An editor or a viewer takes their own seat off every place at once
 *  (MESITA-7536). Anyone on the team may; the owner never leaves. */
async function leaveOrganization({ admin, user }: { admin: SupabaseClient; user: AuthedUser }, id: string): Promise<Response> {
  const { data, error } = await admin.rpc("organization_member_set", {
    p_organization_id: id, p_consumer_id: user.id, p_role: null, p_by: "self",
  });
  if (error) return failWithRequestId(FN, "Couldn't leave. Try again.", error, { step: "leave" });
  const outcome = readOutcome(data);
  if (!outcome.ok) {
    if (outcome.code === "cannot_change_owner") {
      return json({ ok: false, code: outcome.code, error: "The owner can't leave. Move or remove the places instead." }, 409);
    }
    return outcome.code === "not_found"
      ? json({ ok: false, code: "not_found", error: "Organization not found" }, 404)
      : json({ ok: false, code: outcome.code, error: REFUSED.changed.error }, 409);
  }
  await recordOrganizationChange(admin, {
    source: FN, action: "organization_leave", actorId: user.id, organizationId: id, target: { consumer_id: user.id },
  });
  return json({ ok: true });
}

export async function changeOrganizationTeam(
  { admin, user }: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
): Promise<Response> {
  const { organization_id: id, action, consumer_id: consumerId, role } = body;
  if (!isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  const onPerson = action === "role" || action === "remove";
  if (action === "accept" || action === "decline") return await answerJoin({ admin, user }, body);
  if (action === "leave") return await leaveOrganization({ admin, user }, id);
  if (!onPerson && action !== "invite" && action !== "cancel") return json({ ok: false, code: "bad_action", error: "Unknown action" }, 400);
  if (onPerson && !isUuid(consumerId)) return json({ ok: false, error: "consumer_id must be a uuid" }, 400);
  if ((action === "role" || action === "invite") && role !== "editor" && role !== "viewer") {
    return json({ ok: false, code: "bad_role", error: "role must be editor or viewer" }, 400);
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!onPerson && (!EMAIL.test(email) || email.length > 320)) return json({ ok: false, code: "bad_email", error: "Enter a valid email" }, 400);

  try {
    const [organization, placeIds] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const myRole = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !myRole) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    if (!canManage(myRole)) return ownerOnly("Only the organization's owner can do this");

    const audit = (name: "organization_role" | "organization_remove" | "organization_invite" | "organization_invite_cancel", target: Record<string, unknown>) =>
      recordOrganizationChange(admin, { source: FN, action: name, actorId: user.id, organizationId: id, target });

    if (onPerson) {
      const { data, error } = await admin.rpc("organization_member_set", {
        p_organization_id: id,
        p_consumer_id: consumerId,
        p_role: action === "role" ? role : null,
        p_by: user.emailLower ?? user.id,
      });
      if (error) return failWithRequestId(FN, FAILED, error, { step: "member_set" });
      const outcome = readOutcome(data);
      if (!outcome.ok) {
        const refused = REFUSED[outcome.code] ?? { status: 409, error: FAILED };
        return json({ ok: false, code: outcome.code, error: refused.error }, refused.status);
      }
      await audit(action === "role" ? "organization_role" : "organization_remove", { consumer_id: consumerId, role: action === "role" ? role : null });
      return json({ ok: true });
    }

    const open = (await openInvites(admin, placeIds)).find((i) => i.email === email);
    const now = new Date().toISOString();
    if (action === "cancel") {
      if (!open) return json({ ok: false, code: "not_found", error: "Invite not found" }, 404);
      for (const placeId of placeIds) {
        const ended = await revokeOpenInviteTo(admin, placeId, email, now);
        if (ended.error) return failWithRequestId(FN, FAILED, ended.error, { step: "invite_cancel" });
      }
      await audit("organization_invite_cancel", { email });
      return json({ ok: true });
    }

    if (email === user.emailLower) return json({ ok: false, code: "self", error: "You are already on this team" }, 400);
    if (placeIds.length === 0) return json({ ok: false, code: "no_places", error: "Add a place first" }, 400);
    // An invite to some of the places only (one was added since, or a write
    // failed halfway) is finished by asking again.
    if (open && open.places === placeIds.length && body.resend !== true) {
      return json({ ok: false, code: "already_invited", error: "That email is already invited" }, 409);
    }
    const page = await organizationPage(admin, organization, placeIds, user.id, false);
    if (page.members.some((m) => m.email?.toLowerCase() === email && m.places > 0)) {
      return json({ ok: false, code: "already_member", error: "That person is already on the team" }, 409);
    }
    // Read before the invites are written, so nothing after them can fail.
    const inviter = (await personName(admin, user.id)) ?? (user.emailLower ?? "Mesita").split("@")[0];
    let first: { id: string; created_at: string; place_id: string } | null = null;
    for (const placeId of placeIds) {
      const ended = await revokeOpenInviteTo(admin, placeId, email, now);
      if (ended.error) return failWithRequestId(FN, FAILED, ended.error, { step: "invite_resend" });
      const made = await insertInvite(admin, {
        place_id: placeId, email, role: role as "editor" | "viewer", invited_by: myRole === "superadmin" ? null : user.id,
      });
      if (made.error) return failWithRequestId(FN, FAILED, made.error, { step: "invite_insert" });
      first ??= { ...(made.data as { id: string; created_at: string }), place_id: placeId };
    }
    // One email: signing in with it takes every open invite at once.
    const mailed = await sendInviteEmail(admin, {
      inviteId: first!.id,
      placeId: first!.place_id,
      toName: organization.name,
      email,
      role: role as "editor" | "viewer",
      inviter,
      createdAt: first!.created_at,
      days: INVITE_DAYS,
    });
    await audit("organization_invite", { email, role, emailed: mailed.status });
    return json({ ok: true, emailed: mailed.status });
  } catch (err) {
    return failWithRequestId(FN, FAILED, err, { step: "read" });
  }
}
