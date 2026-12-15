"use server";

// A place's team (Settings › Team, General › Notifications): members,
// invites, roles, the owner seat, leaving, and the caller's own switches.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import { type TeamNotifications, readTeamNotifications } from "@/lib/team-notifications";
import type { SeatRole } from "@/lib/roles";

// ── Team (MESITA-3120, MESITA-6944: one owner, editors, viewers; per place) ─

export type TeamMember = {
  id: string;
  name: string | null;
  email: string | null;
  role: SeatRole;
  live: boolean;
  expires_at: string;
  me: boolean;
};

export type InviteRole = "editor" | "viewer";

export type TeamInvite = { id: string; email: string; role: InviteRole; created_at: string };

export type Team = { role: SeatRole | "superadmin"; members: TeamMember[]; invites: TeamInvite[] };

export async function getTeam(placeId: string): Promise<Result<Team>> {
  const r = await efInvoke<Team & { ok: true }>("business-team-get", { place_id: placeId });
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: {
      role: r.data.role,
      members: r.data.members ?? [],
      // An older server sends no role: its invites were all editors.
      invites: (r.data.invites ?? []).map((i) => ({ ...i, role: i.role === "viewer" ? "viewer" : "editor" })),
    },
  };
}

/** Invites one email as an editor or a viewer; Mesita emails them a join link.
 *  `resend` ends this email's open invite first (a new 14 days, a new email). */
export async function inviteMember(
  placeId: string,
  email: string,
  role: InviteRole,
  resend = false,
): Promise<Result<{ invite: TeamInvite; emailed: "sent" | "skipped" | "failed" | null }>> {
  const r = await efInvoke<{ invite: TeamInvite; emailed?: "sent" | "skipped" | "failed" }>("business-editor-invite", {
    place_id: placeId,
    email,
    role,
    ...(resend ? { resend: true } : {}),
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { invite: r.data.invite, emailed: r.data.emailed ?? null } };
}

/** The owner makes a member an editor or a viewer (MESITA-6944). */
export async function setMemberRole(placeId: string, managerId: string, role: InviteRole): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-member-role-set", { place_id: placeId, manager_id: managerId, role });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

/** What a join link shows its signed-in reader (MESITA-6944). */
type JoinInvite = {
  state: "joined" | "other_account" | "ended";
  place_id: string;
  place_name: string | null;
  role: InviteRole;
  email: string | null;
};

export async function getJoinInvite(inviteId: string): Promise<Result<JoinInvite>> {
  const r = await efInvoke<JoinInvite & { ok: true }>("business-invite-get", { invite_id: inviteId });
  if (!r.ok) return fail(r);
  return {
    ok: true,
    data: {
      state: r.data.state,
      place_id: r.data.place_id,
      place_name: r.data.place_name ?? null,
      role: r.data.role === "viewer" ? "viewer" : "editor",
      email: r.data.email ?? null,
    },
  };
}

export async function removeMember(placeId: string, target: { managerId?: string; inviteId?: string }): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-member-remove", {
    place_id: placeId,
    manager_id: target.managerId,
    invite_id: target.inviteId,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

export async function transferOwner(placeId: string, managerId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-owner-transfer", { place_id: placeId, manager_id: managerId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

export async function leavePlace(placeId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-place-leave", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}

/** One of the caller's own phone notification switches for this place
 *  (MESITA-6552, General › Notifications). Every switch comes back. */
export async function setTeamNotifications(
  placeId: string,
  switches: Partial<TeamNotifications>,
): Promise<Result<TeamNotifications>> {
  const r = await efInvoke<{ notifications?: unknown }>("business-notifications-set", { place_id: placeId, switches });
  if (!r.ok) return fail(r);
  const read = readTeamNotifications(r.data.notifications);
  return read ? { ok: true, data: read } : { ok: false, error: "The answer named no switches" };
}
