import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// GENERAL's reads and writes (web-business places/[id]/general, settings/,
// reservations/ and components/team): the place's booking switch and phone,
// whether guests see it, who you are to it, its team, and leaving it. The
// server enforces every rule; these only carry the answers.

const str = z.string().nullish().catch(null);
const generalRead = z.object({
  place: z.object({
    id: z.string(),
    reservations_enabled: z.boolean().nullish().catch(null),
    reservation_target: str,
    phone: str,
    listed: z.boolean().nullish().catch(null),
  }),
  role: str,
  manager: z.object({ role: z.enum(["owner", "editor"]).catch("editor"), method: z.string().catch("other") }).nullish().catch(null),
});

/** How you run the place: owner or editor, and how you proved it. */
export type YourRole = { role: "owner" | "editor"; method: string };

export type GeneralPlace = {
  id: string;
  reservationsOn: boolean;
  /** The place's own booking number; null uses Google's. */
  own: string;
  google: string;
  listed: boolean;
  staff: boolean;
  manager: YourRole | null;
};

/** business-place-get, read for General. */
export async function getGeneral(placeId: string, signal?: AbortSignal): Promise<GeneralPlace> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, generalRead, { signal });
  return fromPlace(r.place, r.role === "superadmin", r.manager ?? null);
}

function fromPlace(p: z.infer<typeof generalRead>["place"], staff: boolean, manager: YourRole | null): GeneralPlace {
  return {
    id: p.id,
    reservationsOn: p.reservations_enabled === true,
    own: (p.reservation_target ?? "").trim(),
    google: (p.phone ?? "").trim(),
    listed: p.listed !== false,
    staff,
    manager,
  };
}

/** business-place-update for General's two writes: the switch (saved as the
 *  operator's answer, web reservationsPatch) and the booking phone (null
 *  goes back to Google's). The fresh row comes back. */
export async function saveGeneral(
  current: GeneralPlace,
  patch: { reservations_enabled: boolean } | { reservation_target: string | null },
): Promise<GeneralPlace> {
  const r = await callBusiness("business-place-update", { id: current.id, ...patch }, z.object({ place: generalRead.shape.place }), { mutation: true });
  return fromPlace(r.place, current.staff, current.manager);
}

const member = z.object({
  id: z.string(),
  name: str,
  email: str,
  role: z.enum(["owner", "editor"]).catch("editor"),
  live: z.boolean().catch(true),
  me: z.boolean().catch(false),
});
const invite = z.object({ id: z.string(), email: z.string(), created_at: z.string() });
const teamRead = z.object({
  role: z.string().catch("editor"),
  members: z.array(member).nullish().catch(null),
  invites: z.array(invite).nullish().catch(null),
});
export type TeamMember = z.infer<typeof member>;
export type TeamInvite = z.infer<typeof invite>;
export type Team = { manage: boolean; members: TeamMember[]; invites: TeamInvite[] };

/** business-team-get: the owner, the editors and the open invites. */
export async function getTeam(placeId: string, signal?: AbortSignal): Promise<Team> {
  const r = await callBusiness("business-team-get", { place_id: placeId }, teamRead, { signal });
  return { manage: r.role === "owner" || r.role === "superadmin", members: r.members ?? [], invites: r.invites ?? [] };
}

const ok = z.unknown();

export async function inviteEditor(placeId: string, email: string): Promise<void> {
  await callBusiness("business-editor-invite", { place_id: placeId, email }, ok, { mutation: true });
}

export async function removeMember(placeId: string, target: { managerId?: string; inviteId?: string }): Promise<void> {
  await callBusiness("business-member-remove", { place_id: placeId, manager_id: target.managerId, invite_id: target.inviteId }, ok, { mutation: true });
}

export async function transferOwner(placeId: string, managerId: string): Promise<void> {
  await callBusiness("business-owner-transfer", { place_id: placeId, manager_id: managerId }, ok, { mutation: true });
}

export async function leavePlace(placeId: string): Promise<void> {
  await callBusiness("business-place-leave", { place_id: placeId }, ok, { mutation: true });
}
