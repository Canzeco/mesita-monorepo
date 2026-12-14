import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// GENERAL's reads and writes (web-business places/[id]/general, settings/,
// reservations/ and components/team): the place's booking switch and phone,
// whether guests see it, who you are to it, your phone notifications for it
// (MESITA-6552), its team, and leaving it. The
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
  manager: z.object({ role: z.enum(["owner", "editor", "viewer"]).catch("viewer"), method: z.string().catch("other") }).nullish().catch(null),
  notifications: z.unknown().optional(),
});

/** The team's phone events (MESITA-6552), in the card's order; the server's
 *  events and defaults are _shared/business/team-push.ts. */
export const NOTIFICATION_EVENTS = ["new_bid", "voucher_sold", "table_request", "payout"] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];
/** Your own switch per event for this place. */
export type Notifications = Record<NotificationEvent, boolean>;

/** The server's switches; null when it sent none (Mesita staff, a failed
 *  read). An event it left out reads on, the server's default. */
function readNotifications(raw: unknown): Notifications | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out = {} as Notifications;
  for (const e of NOTIFICATION_EVENTS) out[e] = r[e] !== false;
  return out;
}

/** How you run the place: owner, editor or viewer, and how you proved it. */
export type YourRole = { role: "owner" | "editor" | "viewer"; method: string };

export type GeneralPlace = {
  id: string;
  reservationsOn: boolean;
  /** The place's own booking number; null uses Google's. */
  own: string;
  google: string;
  listed: boolean;
  staff: boolean;
  manager: YourRole | null;
  /** Your phone notification switches here; null for Mesita staff. */
  notifications: Notifications | null;
};

/** business-place-get, read for General. */
export async function getGeneral(placeId: string, signal?: AbortSignal): Promise<GeneralPlace> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, generalRead, { signal });
  return fromPlace(r.place, r.role === "superadmin", r.manager ?? null, readNotifications(r.notifications));
}

function fromPlace(
  p: z.infer<typeof generalRead>["place"],
  staff: boolean,
  manager: YourRole | null,
  notifications: Notifications | null,
): GeneralPlace {
  return {
    id: p.id,
    reservationsOn: p.reservations_enabled === true,
    own: (p.reservation_target ?? "").trim(),
    google: (p.phone ?? "").trim(),
    listed: p.listed !== false,
    staff,
    manager,
    notifications,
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
  return fromPlace(r.place, current.staff, current.manager, current.notifications);
}

/** business-notifications-set: one of your own switches for this place
 *  (MESITA-6552). Every switch comes back. */
export async function saveNotifications(placeId: string, switches: Partial<Notifications>): Promise<Notifications> {
  const r = await callBusiness("business-notifications-set", { place_id: placeId, switches }, z.object({ notifications: z.unknown() }), { mutation: true });
  const read = readNotifications(r.notifications);
  if (!read) throw new Error("The answer named no switches");
  return read;
}

const member = z.object({
  id: z.string(),
  name: str,
  email: str,
  role: z.enum(["owner", "editor", "viewer"]).catch("viewer"),
  live: z.boolean().catch(true),
  me: z.boolean().catch(false),
});
// An older server sends no role: its invites were all editors.
const invite = z.object({ id: z.string(), email: z.string(), role: z.enum(["editor", "viewer"]).catch("editor"), created_at: z.string() });
const teamRead = z.object({
  role: z.string().catch("viewer"),
  members: z.array(member).nullish().catch(null),
  invites: z.array(invite).nullish().catch(null),
});
export type TeamMember = z.infer<typeof member>;
export type TeamInvite = z.infer<typeof invite>;
/** `role` is yours here (MESITA-6552: Team's grey line says it). */
export type Team = { role: "owner" | "editor" | "viewer" | "superadmin"; manage: boolean; members: TeamMember[]; invites: TeamInvite[] };
export type InviteRole = "editor" | "viewer";

/** business-team-get: the owner, the editors, the viewers and the open invites. */
export async function getTeam(placeId: string, signal?: AbortSignal): Promise<Team> {
  const r = await callBusiness("business-team-get", { place_id: placeId }, teamRead, { signal });
  const role = r.role === "superadmin" || r.role === "owner" || r.role === "editor" ? r.role : "viewer";
  return { role, manage: role === "owner" || role === "superadmin", members: r.members ?? [], invites: r.invites ?? [] };
}

const ok = z.unknown();

const inviteAnswer = z.object({ emailed: z.enum(["sent", "skipped", "failed"]).nullish().catch(null) });

/** Invites one email as an editor or a viewer; Mesita emails them a join link
 *  (MESITA-6944). `resend` ends this email's open invite first. Answers
 *  whether the email went out. */
export async function inviteMember(placeId: string, email: string, role: InviteRole, resend = false): Promise<"sent" | "skipped" | "failed" | null> {
  const r = await callBusiness("business-editor-invite", { place_id: placeId, email, role, ...(resend ? { resend: true } : {}) }, inviteAnswer, { mutation: true });
  return r.emailed ?? null;
}

/** The owner makes a member an editor or a viewer (MESITA-6944). */
export async function setMemberRole(placeId: string, managerId: string, role: InviteRole): Promise<void> {
  await callBusiness("business-member-role-set", { place_id: placeId, manager_id: managerId, role }, ok, { mutation: true });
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

// WAITER PHONES (MESITA-6780, web general/WaiterPhonesCard): the phones
// paired to scan guests' QR and take their payments. Any member reads them;
// the owner (and staff) pair one with a one-time QR and remove one.
const waiterPhone = z.object({
  id: z.string(),
  label: z.string().catch("Phone"),
  paired_at: z.string(),
  last_seen_at: z.string().nullish().catch(null),
});
export type WaiterPhone = z.infer<typeof waiterPhone>;
export type WaiterPhones = { manage: boolean; phones: WaiterPhone[] };

/** business-waiter-phones-list: the place's paired phones and whether you may change them. */
export async function getWaiterPhones(placeId: string, signal?: AbortSignal): Promise<WaiterPhones> {
  const r = await callBusiness(
    "business-waiter-phones-list",
    { place_id: placeId },
    z.object({ can_manage: z.boolean().catch(false), phones: z.array(waiterPhone).nullish().catch(null) }),
    { signal },
  );
  return { manage: r.can_manage, phones: r.phones ?? [] };
}

/** business-waiter-pair-start: a link good 15 minutes that pairs one phone once. */
export async function startWaiterPairing(placeId: string): Promise<{ url: string; expiresAt: string }> {
  const r = await callBusiness("business-waiter-pair-start", { place_id: placeId }, z.object({ pair_url: z.string(), expires_at: z.string() }), { mutation: true });
  return { url: r.pair_url, expiresAt: r.expires_at };
}

/** business-waiter-phone-remove: that phone is signed out at once. */
export async function removeWaiterPhone(placeId: string, phoneId: string): Promise<void> {
  await callBusiness("business-waiter-phone-remove", { place_id: placeId, phone_id: phoneId }, ok, { mutation: true });
}
