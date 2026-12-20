// The team card draws one team from two doors (MESITA-7443): an
// organization's, the one its owner changes, and one place's, for Mesita staff
// on Admin, who only read it there and may change its owner. A team is never
// changed at one place (MESITA-7536, Pato: "always, never place").

import type { Result } from "@/lib/api/core";
import { changeOrganizationTeam, getOrganizationTeam } from "@/lib/api/organization";
import { getTeam, type InviteRole, type Team, transferOwner } from "@/lib/api/team";

type TeamChanges = {
  invite: (email: string, role: InviteRole, resend?: boolean) => Promise<Result<{ emailed: string | null }>>;
  setRole: (memberId: string, role: InviteRole) => Promise<Result<unknown>>;
  remove: (memberId: string) => Promise<Result<unknown>>;
  cancelInvite: (inviteId: string) => Promise<Result<unknown>>;
};

export type TeamApi = {
  load: () => Promise<Result<Team>>;
  /** Absent on a place: its team is its organization's. */
  change?: TeamChanges;
  /** Absent on an organization: it is never handed over (MESITA-7469). */
  makeOwner?: (memberId: string) => Promise<Result<unknown>>;
};

export type TeamOf = { placeId: string } | { organizationId: string };

export function teamApi(of: TeamOf): TeamApi {
  if ("placeId" in of) {
    const { placeId } = of;
    return { load: () => getTeam(placeId), makeOwner: (id) => transferOwner(placeId, id) };
  }
  const { organizationId } = of;
  return {
    load: () => getOrganizationTeam(organizationId),
    change: {
      invite: (email, role, resend) => changeOrganizationTeam(organizationId, { action: "invite", email, role, ...(resend ? { resend } : {}) }),
      setRole: (id, role) => changeOrganizationTeam(organizationId, { action: "role", consumer_id: id, role }),
      remove: (id) => changeOrganizationTeam(organizationId, { action: "remove", consumer_id: id }),
      cancelInvite: (email) => changeOrganizationTeam(organizationId, { action: "cancel", email }),
    },
  };
}
