// Who may open a place in the Business app (MESITA-3103). The server answers
// it; hiding a link is never the gate.
//
//   superadmin  the caller's email is in public.super_admins (any place)
//   owner       the caller's live place_members row for this place has
//               role owner (one per place, MESITA-3120): team, Premier money
//   editor      a live row with role editor: profile, customers, vouchers,
//               gifts, bids, cash; sees Premier (MESITA-6944)
//   viewer      a live row with role viewer: sees the profile, Premier,
//               views, visits and the team; changes nothing (MESITA-6944)
//   (live = revoked_at null; expires_at is 'infinity', MESITA-3179)
//
// Anyone else gets 404, never 403: whether a place exists, or who runs it,
// is not something a stranger learns from this door.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { checkSuperAdmin } from "../core/auth-super-admin.ts";
import { json } from "../core/http.ts";

export type PlaceRole = "superadmin" | "owner" | "editor" | "viewer";
export type SeatRole = "owner" | "editor" | "viewer";

export type ManagerRow = {
  id: string;
  place_id: string;
  consumer_id: string;
  method: "phone_match" | "phone_code" | "review" | "invite";
  role: SeatRole;
  verified_at: string;
  expires_at: string;
  revoked_at: string | null;
};

export const MANAGER_COLUMNS = "id, place_id, consumer_id, method, role, verified_at, expires_at, revoked_at";

/** A row grants the place until it is revoked. Since MESITA-3179 every row
 *  is written with expires_at 'infinity' (PostgREST returns the string
 *  "infinity", which Date.parse reads as NaN), so infinity is live; an older
 *  finite date still ends the row. Pure. */
export function isLiveManager(
  row: Pick<ManagerRow, "revoked_at" | "expires_at"> | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!row || row.revoked_at) return false;
  if (row.expires_at === "infinity") return true;
  const ends = Date.parse(row.expires_at);
  return Number.isFinite(ends) && ends > now;
}

/** The caller's unrevoked row for this place (live or expired), or null. */
export async function managerRow(
  admin: SupabaseClient,
  placeId: string,
  consumerId: string,
): Promise<ManagerRow | null> {
  const { data, error } = await admin
    .from("place_members")
    .select(MANAGER_COLUMNS)
    .eq("place_id", placeId)
    .eq("consumer_id", consumerId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error) throw new Error(`place_members: ${error.message}`);
  return (data as ManagerRow | null) ?? null;
}

/** `seat` (MESITA-7696): the caller's own live seat on the place, whatever
 *  `role` says. Mesita staff answer `superadmin` with no `manager` even when
 *  they hold a seat, so a page that is its owner's alone (Settings › Place)
 *  reads `seat`. It opens no door: every guard still reads `role`. Null for
 *  staff with no seat, or whose seat read failed. */
type PlaceAccess = { role: PlaceRole; manager: ManagerRow | null; seat: SeatRole | null };

/** The role this caller has on this place, or null. Throws on a failed read. */
export async function placeAccess(
  admin: SupabaseClient,
  user: AuthedUser,
  placeId: string,
): Promise<PlaceAccess | null> {
  // Both reads start together (MESITA-5466): one round trip instead of two.
  // The manager read is wasted for Mesita staff (one indexed lookup), and its
  // error must not reach them: staff wins, so its rejection is handled here
  // and only rethrown for a caller who is not staff.
  const managerP = managerRow(admin, placeId, user.id).then(
    (row) => ({ ok: true as const, row }),
    (err: unknown) => ({ ok: false as const, err }),
  );
  const staff = await checkSuperAdmin(admin, user);
  const m = await managerP;
  if (staff) return { role: "superadmin", manager: null, seat: m.ok && isLiveManager(m.row) && m.row ? seatRole(m.row.role) : null };
  if (!m.ok) throw m.err;
  const row = m.row;
  return isLiveManager(row) && row ? { role: seatRole(row.role), manager: row, seat: seatRole(row.role) } : null;
}

/** Whether this person holds the place's live owner seat. Mesita staff
 *  without the seat do not own it (business-commerce-terminate, MESITA-7124).
 *  Throws on a failed read. */
export async function ownsPlace(admin: SupabaseClient, userId: string, placeId: string): Promise<boolean> {
  const row = await managerRow(admin, placeId, userId);
  return isLiveManager(row) && row?.role === "owner";
}

/** A seat's stored role; anything unknown reads as the least, viewer. Pure. */
export function seatRole(role: unknown): SeatRole {
  return role === "owner" || role === "editor" ? role : "viewer";
}

/** May this caller change the place (profile, photos) and work its guests
 *  (customers, vouchers, gifts, bids, cash)? Everyone but a viewer
 *  (MESITA-6944). Pure. */
export function canEdit(role: PlaceRole): boolean {
  return role !== "viewer";
}

/** The refusal a viewer gets on a door that changes or works the place. */
export function viewerRefused(error = "Viewers can't change this place"): Response {
  return json({ ok: false, code: "viewer_only", error }, 403);
}

/** May this caller manage the team and Premier money? The owner and Mesita staff. Pure. */
export function canManage(role: PlaceRole): boolean {
  return role === "owner" || role === "superadmin";
}

/** The refusal an editor gets on an owner-only door; a door may say what
 *  the owner alone does. */
export function ownerOnly(error = "Only the place's owner can do this"): Response {
  return json({ ok: false, code: "owner_only", error }, 403);
}

/** placeAccess as an EF gate: the access, or the Response to return. */
export async function requirePlaceAccess(
  admin: SupabaseClient,
  user: AuthedUser,
  placeId: string,
): Promise<PlaceAccess | Response> {
  try {
    const access = await placeAccess(admin, user, placeId);
    if (!access) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    return access;
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : "Access check failed" }, 500);
  }
}
