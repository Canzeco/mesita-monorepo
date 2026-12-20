"use server";

// One place's team, read (Admin › Team), and its owner, which staff change.
// Every other change is the organization's (lib/api/organization.ts, MESITA-7536).
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { SeatRole } from "@/lib/roles";

// ── Team (MESITA-3120, MESITA-6944: one owner, editors, viewers) ─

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

export async function transferOwner(placeId: string, managerId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-owner-transfer", { place_id: placeId, manager_id: managerId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}
