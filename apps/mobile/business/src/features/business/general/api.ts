import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// TEAM's reads and writes (web-business places/[id]/settings, components/team
// and lib/api/team): one place's team, your own push switches on its seat
// (MESITA-6552; Account draws them, one set for all your seats, MESITA-7660),
// and leaving it. General, which also held the booking switch,
// the phone and visibility, is gone (MESITA-7589): those live in Profile's
// Reservations pill and on Admin. The server enforces every rule; these only
// carry the answers.

const str = z.string().nullish().catch(null);

/** The team's phone events (MESITA-6552), in the card's order; the server's
 *  events and defaults are _shared/business/team-push.ts. */
export const NOTIFICATION_EVENTS = ["new_bid", "voucher_sold", "table_request", "payout"] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];
/** Your own switch per event for this place. */
export type Notifications = Record<NotificationEvent, boolean>;

/** The server's switches; null when it sent none (Mesita staff without a
 *  seat, a failed read). An event it left out reads on, the server's default. */
function readNotifications(raw: unknown): Notifications | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out = {} as Notifications;
  for (const e of NOTIFICATION_EVENTS) out[e] = r[e] !== false;
  return out;
}

/** business-place-get, read for your switches here: null when you hold no seat. */
export async function getNotifications(placeId: string, signal?: AbortSignal): Promise<Notifications | null> {
  const r = await callBusiness("business-place-get", { place_id: placeId }, z.object({ notifications: z.unknown().optional() }), { signal });
  return readNotifications(r.notifications);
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
