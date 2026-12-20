// The team card's calls (MESITA-3120): one place's team, the only kind there
// is (MESITA-7554). Mesita staff also make a member the owner.

import type { Result } from "@/lib/api/core";
import { getTeam, inviteMember, type InviteRole, removeMember, setMemberRole, type Team, transferOwner } from "@/lib/api/team";

export type TeamApi = {
  load: () => Promise<Result<Team>>;
  invite: (email: string, role: InviteRole, resend?: boolean) => Promise<Result<{ emailed: string | null }>>;
  setRole: (memberId: string, role: InviteRole) => Promise<Result<unknown>>;
  remove: (memberId: string) => Promise<Result<unknown>>;
  cancelInvite: (inviteId: string) => Promise<Result<unknown>>;
  makeOwner: (memberId: string) => Promise<Result<unknown>>;
};

export function teamApi(placeId: string): TeamApi {
  return {
    load: () => getTeam(placeId),
    invite: (email, role, resend) => inviteMember(placeId, email, role, resend),
    setRole: (id, role) => setMemberRole(placeId, id, role),
    remove: (id) => removeMember(placeId, { managerId: id }),
    cancelInvite: (id) => removeMember(placeId, { inviteId: id }),
    makeOwner: (id) => transferOwner(placeId, id),
  };
}
