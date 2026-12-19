"use server";

// Organizations (MESITA-7443): the naming step, the Organization page and the
// one team over its places. Server actions over business-organization-*; the
// shared core is lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { InviteRole, Team } from "@/lib/api/team";
import type { SeatRole } from "@/lib/roles";

export type OrganizationPlace = { place_id: string; name: string | null; photo: string | null };

/** What the naming step asks about: places in no organization, the caller's
 *  organizations, and everyone else with a seat on any of those places. */
export type OrganizationSetup = {
  places: OrganizationPlace[];
  organizations: { id: string; name: string; place_ids: string[] }[];
  people: { consumer_id: string; name: string | null; email: string | null }[];
  seats: { consumer_id: string; place_id: string; role: SeatRole }[];
};

type OrganizationPage = {
  organization: { id: string; name: string };
  role: SeatRole | "superadmin";
  places: OrganizationPlace[];
  members: { consumer_id: string; name: string | null; email: string | null; role: SeatRole; places: number; everywhere: boolean; me: boolean }[];
  invites: { email: string; role: InviteRole; created_at: string; places: number }[];
};

export async function getOrganizationSetup(): Promise<Result<OrganizationSetup>> {
  const r = await efInvoke<OrganizationSetup & { ok: true }>("business-organization-get", {});
  if (!r.ok) return fail(r);
  const { places, organizations, people, seats } = r.data;
  return { ok: true, data: { places, organizations, people, seats } };
}

export async function getOrganization(id: string): Promise<Result<OrganizationPage>> {
  const r = await efInvoke<OrganizationPage & { ok: true }>("business-organization-get", { organization_id: id });
  return r.ok ? { ok: true, data: r.data } : fail(r);
}

/** The organization's team in the team card's shape: a member is their
 *  account, an invite is its email. */
export async function getOrganizationTeam(id: string): Promise<Result<Team>> {
  const r = await getOrganization(id);
  if (!r.ok) return r;
  const total = r.data.places.length;
  return {
    ok: true,
    data: {
      role: r.data.role,
      members: r.data.members.map((m) => ({
        id: m.consumer_id, name: m.name, email: m.email, role: m.role, live: true, expires_at: "infinity", me: m.me,
        ...(m.everywhere || m.role === "owner" ? {} : { partly: { places: m.places, total } }),
      })),
      invites: r.data.invites.map((i) => ({ id: i.email, email: i.email, role: i.role, created_at: i.created_at })),
    },
  };
}

export async function saveOrganization(input: {
  organizationId: string | null;
  name: string;
  placeIds?: string[];
  people?: { consumer_id: string; role: InviteRole | null }[];
}): Promise<Result<{ organization_id: string }>> {
  const r = await efInvoke<{ organization_id: string }>("business-organization-set", {
    organization_id: input.organizationId,
    name: input.name,
    place_ids: input.placeIds ?? [],
    people: input.people ?? [],
  });
  return r.ok ? { ok: true, data: { organization_id: r.data.organization_id } } : fail(r);
}

type TeamChange =
  | { action: "role"; consumer_id: string; role: InviteRole }
  | { action: "remove"; consumer_id: string }
  | { action: "invite"; email: string; role: InviteRole; resend?: boolean }
  | { action: "cancel"; email: string };

export async function changeOrganizationTeam(
  organizationId: string,
  change: TeamChange,
): Promise<Result<{ emailed: "sent" | "skipped" | "failed" | null }>> {
  const r = await efInvoke<{ emailed?: "sent" | "skipped" | "failed" }>("business-organization-team-set", {
    organization_id: organizationId,
    ...change,
  });
  return r.ok ? { ok: true, data: { emailed: r.data.emailed ?? null } } : fail(r);
}
