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
  /** Its owner offered it to this email, who has not answered. `opens_at`:
   *  from when they can accept (24 hours after the offer); `ends_at`: when the
   *  offer ends. Both absent from an older server. */
  move?: { email: string; offered_at: string; opens_at?: string; ends_at?: string } | null;
  /** What guests hold there now (MESITA-7477). `blocked`: it cannot be
   *  offered, because they hold credit or a payment is on its way. Null or
   *  absent: not known. */
  credit?: { owed_cents: number; currency: string | null; blocked: boolean } | null;
};
export type JoinRequest = { id: string; email: string | null; method: "phone_code" | "review"; place_id: string; place: string | null; created_at: string };
/** A place another person offered the caller. */
export type PlaceOffer = {
  place_id: string;
  name: string | null;
  photo: string | null;
  from: string | null;
  offered_at: string;
  opens_at?: string;
  ends_at?: string;
  /** What guests hold there now; null or absent: not known. */
  owed_cents?: number | null;
  currency?: string | null;
};

type OrganizationPage = {
  /** `logo` absent from an older server. */
  organization: { id: string; name: string; logo?: string | null };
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

/** `form`: organization_id and file. Saved at once (MESITA-7537). */
export async function uploadOrganizationLogo(form: FormData): Promise<Result<null>> {
  const r = await efInvoke<{ logo: string }>("business-organization-logo-upload", form);
  return r.ok ? { ok: true, data: null } : fail(r);
}

export async function removeOrganizationLogo(id: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-organization-set", { organization_id: id, logo: null });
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

type MoveChange =
  | { action: "offer"; email: string }
  | { action: "cancel" | "decline" }
  /** `owed_cents` and `currency`: the guest credit the Accept dialog showed. */
  | { action: "accept"; owed_cents?: number; currency?: string };
export type MoveRefusal = {
  ok: false;
  error: string;
  code: string | null;
  /** 500: the server could not say whether it changed anything. */
  status: number;
  /** With `changed` and `credit`: what guests hold now. */
  owed_cents?: number;
  currency?: string | null;
};

/** One place to another person (MESITA-7469, MESITA-7477): its owner offers
 *  it to an email, and the person signed in with that email accepts, from 24
 *  hours later, or declines. `email_sent` false: the offer is saved and its
 *  email did not go. */
export async function moveOrganizationPlace(
  placeId: string,
  change: MoveChange,
): Promise<{ ok: true; data: { email_sent: boolean | null } } | MoveRefusal> {
  const r = await efInvoke<{ ok: true; email_sent?: boolean }>("business-organization-place-move", { place_id: placeId, ...change });
  if (r.ok) return { ok: true, data: { email_sent: r.data.email_sent ?? null } };
  const body = (r.data ?? {}) as { owed_cents?: unknown; currency?: unknown };
  return {
    ok: false, error: r.error, code: r.code, status: r.status,
    ...(typeof body.owed_cents === "number" ? { owed_cents: body.owed_cents, currency: typeof body.currency === "string" ? body.currency : null } : {}),
  };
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
