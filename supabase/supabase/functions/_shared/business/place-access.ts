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
import { businessNames } from "./business-profile.ts";
import type { AuthedUser } from "../core/auth.ts";
import { checkSuperAdmin } from "../core/auth-super-admin.ts";
import { json } from "../core/http.ts";
import { consumerSelect, foldInstagram } from "../consumers/consumer-instagram.ts";
import type { PendingRequestView } from "./pending-verification.ts";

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
 *  the owner alone does (business-bid-accept, MESITA-6771). */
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

export type OwnerView = {
  id: string;
  consumer_id: string;
  name: string | null;
  phone: string | null;
  instagram_handle: string | null;
  member_number: string | null;
  method: ManagerRow["method"];
  role: ManagerRow["role"];
  verified_at: string;
  expires_at: string;
  live: boolean;
};

/** One pending request with the guest's own facts; its shape lives in
 *  pending-verification.ts, the one the admin console imports (MESITA-5909). */
export type { PendingRequestView };

type ConsumerFacts = {
  id: string;
  phone: string | null;
  instagram_handle: string | null;
  code: string | null;
};

async function consumerFacts(admin: SupabaseClient, ids: string[]): Promise<Map<string, ConsumerFacts>> {
  const out = new Map<string, ConsumerFacts>();
  if (ids.length === 0) return out;
  const cols = "id, phone, instagram_handle, code";
  const { data, error } = await admin
    .from("consumers")
    .select(consumerSelect(cols))
    .in("id", [...new Set(ids)]);
  if (error) {
    console.error("[place-access] consumers:", error.message);
    return out;
  }
  for (const raw of (data ?? []) as unknown as Record<string, unknown>[]) {
    const row = foldInstagram(raw, cols) as unknown as ConsumerFacts;
    out.set(row.id, row);
  }
  return out;
}


/** One person's "First Last" for an invite email (MESITA-6944), else null.
 *  A failed read is logged and answers null. */
export async function personName(admin: SupabaseClient, consumerId: string): Promise<string | null> {
  // The Business face (MESITA-7576), never the guest profile's name.
  return (await businessNames(admin, [consumerId])).get(consumerId) ?? null;
}

/** Who runs a place and who asked to (staff only). A failed read answers
 *  `{ error }`: an empty list would read as "no owners, nothing pending". */
export async function listPlaceOwners(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ owners: OwnerView[]; pending: PendingRequestView[] } | { error: string }> {
  const [rows, reqs] = await Promise.all([
    admin.from("place_members").select(MANAGER_COLUMNS).eq("place_id", placeId).is("revoked_at", null)
      .order("verified_at", { ascending: false }),
    admin.from("place_verification_requests")
      .select("id, place_id, consumer_id, name, role, contact, note, created_at")
      .eq("place_id", placeId).eq("status", "pending").order("created_at", { ascending: true }),
  ]);
  if (rows.error) {
    console.error("[place-access] place_members:", rows.error.message);
    return { error: rows.error.message };
  }
  if (reqs.error) {
    console.error("[place-access] place_verification_requests:", reqs.error.message);
    return { error: reqs.error.message };
  }
  return await shapeOwners(
    admin,
    (rows.data ?? []) as ManagerRow[],
    (reqs.data ?? []) as Omit<PendingRequestView, "phone" | "instagram_handle" | "member_number">[],
  );
}

export async function shapeOwners(
  admin: SupabaseClient,
  rows: ManagerRow[],
  reqs: Omit<PendingRequestView, "phone" | "instagram_handle" | "member_number">[],
): Promise<{ owners: OwnerView[]; pending: PendingRequestView[] }> {
  // A member's name is their Business face (MESITA-7576: only sign-in is
  // shared with the guest app), else null and the team shows the email. The
  // claim facts below (phone, Instagram, member number) are the guest app's:
  // a claim is made there.
  const [facts, names] = await Promise.all([
    consumerFacts(admin, [...rows.map((r) => r.consumer_id), ...reqs.map((r) => r.consumer_id)]),
    businessNames(admin, rows.map((r) => r.consumer_id)),
  ]);
  const now = Date.now();
  return {
    owners: rows.map((r) => {
      const c = facts.get(r.consumer_id);
      return {
        id: r.id,
        consumer_id: r.consumer_id,
        name: names.get(r.consumer_id) ?? null,
        phone: c?.phone ?? null,
        instagram_handle: c?.instagram_handle ?? null,
        member_number: c?.code ?? null,
        method: r.method,
        role: r.role,
        verified_at: r.verified_at,
        expires_at: r.expires_at,
        live: isLiveManager(r, now),
      };
    }),
    pending: reqs.map((r) => {
      const c = facts.get(r.consumer_id);
      return {
        ...r,
        phone: c?.phone ?? null,
        instagram_handle: c?.instagram_handle ?? null,
        member_number: c?.code ?? null,
      };
    }),
  };
}
