"use server";

// Organizations (MESITA-7443): the naming step, the Organization page and the
// one team over its places. Server actions over business-organization-*; the
// shared core is lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { InviteRole, Team } from "@/lib/api/team";
import type { SeatRole } from "@/lib/roles";

export type OrganizationPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  /** It sells credit today, which a new owner must sign for again. */
  sells?: boolean;
  /** The owner is taking it out, and its guests still hold credit. */
  closing?: { since: string; owed_cents: number; currency: string | null } | null;
};
export type JoinRequest = { id: string; email: string | null; method: "phone_code" | "review"; place_id: string; place: string | null; created_at: string };
export type Handover = { consumer_id: string; offered_at: string; to_me: boolean };

/** What the naming step asks about: places in no organization, the caller's
 *  organizations, and everyone else with a seat on any of those places. */
export type OrganizationSetup = {
  places: OrganizationPlace[];
  organizations: { id: string; name: string; place_ids: string[] }[];
  people: { consumer_id: string; name: string | null; email: string | null }[];
  seats: { consumer_id: string; place_id: string; role: SeatRole }[];
};

type OrganizationPage = {
  organization: { id: string; name: string; logo_url?: string | null };
  role: SeatRole | "superadmin";
  places: OrganizationPlace[];
  members: { consumer_id: string; name: string | null; email: string | null; role: SeatRole; places: number; everywhere: boolean; me: boolean }[];
  invites: { email: string; role: InviteRole; created_at: string; places: number }[];
  /** Absent from an older server, as `handover` is. */
  requests?: JoinRequest[];
  handover?: Handover | null;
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
  | { action: "cancel"; email: string }
  | { action: "accept"; request_id: string; role: InviteRole }
  | { action: "decline"; request_id: string };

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

/** The whole organization to a member: offered by its owner, or given at once
 *  by Mesita staff (`assign`). */
export async function handOverOrganization(
  organizationId: string,
  change: { action: "offer" | "assign"; consumer_id: string } | { action: "cancel" | "accept" | "decline" },
): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-organization-handover", { organization_id: organizationId, ...change });
  return r.ok ? { ok: true, data: null } : fail(r);
}

/** Takes a place out, or stops taking it out. `closing`: guests hold credit. */
export async function removeOrganizationPlace(
  organizationId: string,
  placeId: string,
  action: "close" | "cancel",
): Promise<Result<{ outcome: "removed" | "closing" | "open" }>> {
  const r = await efInvoke<{ outcome: "removed" | "closing" | "open" }>("business-organization-place-remove", {
    organization_id: organizationId, place_id: placeId, action,
  });
  return r.ok ? { ok: true, data: { outcome: r.data.outcome } } : fail(r);
}

/** `form`: organization_id, and the file; no file takes the logo away. */
export async function setOrganizationLogo(form: FormData): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-organization-logo-set", form);
  return r.ok ? { ok: true, data: null } : fail(r);
}

export async function deleteOrganization(id: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-organization-set", { organization_id: id, delete: true });
  return r.ok ? { ok: true, data: null } : fail(r);
}
