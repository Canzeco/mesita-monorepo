// The team card draws one team from two doors (MESITA-7443): an
// organization's, the one its owner runs, and one place's, for Mesita staff on
// Admin. Each answers the same calls.

import type { Result } from "@/lib/api/core";
import { changeOrganizationTeam, getOrganizationTeam } from "@/lib/api/organization";
import { getTeam, inviteMember, type InviteRole, removeMember, setMemberRole, type Team, transferOwner } from "@/lib/api/team";

export type TeamApi = {
  load: () => Promise<Result<Team>>;
  invite: (email: string, role: InviteRole, resend?: boolean) => Promise<Result<{ emailed: string | null }>>;
  setRole: (memberId: string, role: InviteRole) => Promise<Result<unknown>>;
  remove: (memberId: string) => Promise<Result<unknown>>;
  cancelInvite: (inviteId: string) => Promise<Result<unknown>>;
  /** Absent: the owner cannot be changed here (an organization is never
   *  handed over, MESITA-7469). */
  makeOwner?: (memberId: string) => Promise<Result<unknown>>;
};

export type TeamOf = { placeId: string } | { organizationId: string };

export function teamApi(of: TeamOf): TeamApi {
  if ("placeId" in of) {
    const { placeId } = of;
    return {
      load: () => getTeam(placeId),
      invite: (email, role, resend) => inviteMember(placeId, email, role, resend),
      setRole: (id, role) => setMemberRole(placeId, id, role),
      remove: (id) => removeMember(placeId, { managerId: id }),
      cancelInvite: (id) => removeMember(placeId, { inviteId: id }),
      makeOwner: (id) => transferOwner(placeId, id),
    };
  }
  const { organizationId } = of;
  return {
    load: () => getOrganizationTeam(organizationId),
    invite: (email, role, resend) => changeOrganizationTeam(organizationId, { action: "invite", email, role, ...(resend ? { resend } : {}) }),
    setRole: (id, role) => changeOrganizationTeam(organizationId, { action: "role", consumer_id: id, role }),
    remove: (id) => changeOrganizationTeam(organizationId, { action: "remove", consumer_id: id }),
    cancelInvite: (email) => changeOrganizationTeam(organizationId, { action: "cancel", email }),
  };
}
