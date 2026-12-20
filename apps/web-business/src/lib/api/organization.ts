"use server";

// Organizations (MESITA-7443, MESITA-7469): the Organization page, the one
// team over its places, and moving a place to another person. Server actions
// over business-organization-*; the shared core is lib/api/core.ts.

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
  /** Its owner offered it to this email, who has not answered. */
  move?: { email: string; offered_at: string } | null;
};
export type JoinRequest = { id: string; email: string | null; method: "phone_code" | "review"; place_id: string; place: string | null; created_at: string };
/** A place another person offered the caller. */
export type PlaceOffer = { place_id: string; name: string | null; photo: string | null; from: string | null; offered_at: string };

type OrganizationPage = {
  organization: { id: string; name: string };
  role: SeatRole | "superadmin";
  places: OrganizationPlace[];
  members: { consumer_id: string; name: string | null; email: string | null; role: SeatRole; places: number; everywhere: boolean; me: boolean }[];
  invites: { email: string; role: InviteRole; created_at: string; places: number }[];
  /** Absent from an older server, as `offers` is. */
  requests?: JoinRequest[];
  offers?: PlaceOffer[];
};

/** `id` null: the caller's own, made now if they had none. */
export async function getOrganization(id: string | null): Promise<Result<OrganizationPage>> {
  const r = await efInvoke<OrganizationPage & { ok: true }>("business-organization-get", id ? { organization_id: id } : {});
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

export async function renameOrganization(id: string, name: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-organization-set", { organization_id: id, name });
  return r.ok ? { ok: true, data: null } : fail(r);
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

/** One place to another person (MESITA-7469): its owner offers it to an
 *  email, and the person signed in with that email accepts or declines. */
export async function moveOrganizationPlace(
  placeId: string,
  change: { action: "offer"; email: string } | { action: "cancel" | "accept" | "decline" },
): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-organization-place-move", { place_id: placeId, ...change });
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
