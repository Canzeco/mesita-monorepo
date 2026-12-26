// A place's team as the Team card reads it (MESITA-7869, out of
// business-team-get): the live seats with their Google emails, owner first,
// and the open invites for those who may manage the team.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { memberEmails } from "./member-emails.ts";
import { MANAGER_COLUMNS, type ManagerRow } from "./place-access.ts";
import { type OpenInvite, readOpenInvites } from "./place-invites.ts";
import { type OwnerView, shapeOwners } from "./place-owners.ts";

const ROLE_ORDER: Record<string, number> = { owner: 0, editor: 1, viewer: 2 };

export type TeamMember = {
  id: string;
  name: string | null;
  email: string | null;
  role: OwnerView["role"];
  live: boolean;
  expires_at: string;
  me: boolean;
};

/** The members (owner, editors, viewers; each group oldest first) and, when
 *  `withInvites`, the open invites, else []. `error` is the message of the
 *  read or email lookup that failed. */
export async function readTeam(
  admin: SupabaseClient,
  placeId: string,
  opts: { userId: string; withInvites: boolean },
): Promise<{ members: TeamMember[]; invites: OpenInvite[] } | { error: string }> {
  const rows = await admin.from("place_members").select(MANAGER_COLUMNS).eq("place_id", placeId).is("revoked_at", null)
    .order("verified_at", { ascending: true });
  if (rows.error) return { error: rows.error.message };
  const managers = (rows.data ?? []) as ManagerRow[];
  const { owners } = await shapeOwners(admin, managers, []);

  // Google emails come from auth (consumers rows carry none).
  let emails: Map<string, string | null>;
  try {
    emails = await memberEmails(admin, managers.map((m) => m.consumer_id));
  } catch (err) {
    return { error: err instanceof Error ? err.message : "member_email" };
  }

  let invites: OpenInvite[] = [];
  if (opts.withInvites) {
    const inv = await readOpenInvites(admin, placeId);
    if ("error" in inv) return inv;
    invites = inv.invites;
  }

  const members = owners
    .map((o) => ({
      id: o.id,
      name: o.name,
      email: emails.get(o.consumer_id) ?? null,
      role: o.role,
      live: o.live,
      expires_at: o.expires_at,
      me: o.consumer_id === opts.userId,
    }))
    // The owner, then editors, then viewers; each group oldest first.
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]);

  return { members, invites };
}
