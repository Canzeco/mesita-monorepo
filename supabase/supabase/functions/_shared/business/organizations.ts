// Organizations (MESITA-7443): one name and one team over several places.
//
// An organization is never a way in. place_members is the only table a guard
// reads, so `organizationRole` below decides who may see and manage the
// organization itself, and nothing about any place. It holds no money either.
//
// The team is the live seats on the organization's places, read here as one
// row per person. Every write is one of two SQL functions (organization_save,
// organization_member_set); a place that changes hands leaves by a trigger.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { checkSuperAdmin } from "../core/auth-super-admin.ts";
import { readPlaces } from "../places/place-read.ts";
import { memberEmails } from "./member-emails.ts";
import { INVITE_DAYS } from "./place-invites.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow, type SeatRole, shapeOwners } from "./place-access.ts";

export type OrganizationRow = { id: string; name: string; owner_id: string };
type PlaceCard = { place_id: string; name: string | null; photo: string | null };
type Seat = { consumer_id: string; place_id: string; role: SeatRole };
type Person = { consumer_id: string; name: string | null; email: string | null };

export type TeamPerson = Person & {
  /** Their role; the strongest when it differs from place to place. */
  role: SeatRole;
  /** How many of the organization's places they can open. */
  places: number;
  /** The same role everywhere and every place: what a change here restores. */
  everywhere: boolean;
  me: boolean;
};
export type TeamInvite = { email: string; role: "editor" | "viewer"; created_at: string; places: number };

const RANK: Record<SeatRole, number> = { owner: 0, editor: 1, viewer: 2 };

function must<T>(what: string, r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

export async function readOrganization(admin: SupabaseClient, id: string): Promise<OrganizationRow | null> {
  return must("organizations", await admin.from("organizations").select("id, name, owner_id").eq("id", id).maybeSingle()) as OrganizationRow | null;
}

export async function organizationPlaceIds(admin: SupabaseClient, id: string): Promise<string[]> {
  const rows = must("organization_places", await admin.from("organization_places").select("place_id").eq("organization_id", id).order("created_at"));
  return (rows as { place_id: string }[]).map((r) => r.place_id);
}

async function liveSeats(admin: SupabaseClient, placeIds: string[]): Promise<ManagerRow[]> {
  if (placeIds.length === 0) return [];
  const rows = must("place_members", await admin.from("place_members").select(MANAGER_COLUMNS).in("place_id", placeIds).is("revoked_at", null)
    .order("verified_at", { ascending: true })) as ManagerRow[];
  return rows.filter((r) => isLiveManager(r));
}

/** Who the caller is to an organization: staff, its owner, the strongest seat
 *  they hold on one of its places, or null (a stranger: the caller's 404). */
export async function organizationRole(
  admin: SupabaseClient,
  user: AuthedUser,
  organization: OrganizationRow,
  placeIds: string[],
): Promise<SeatRole | "superadmin" | null> {
  if (await checkSuperAdmin(admin, user)) return "superadmin";
  if (organization.owner_id === user.id) return "owner";
  const mine = (await liveSeats(admin, placeIds)).filter((s) => s.consumer_id === user.id);
  return mine.map((s) => s.role).sort((a, b) => RANK[a] - RANK[b])[0] ?? null;
}

async function people(admin: SupabaseClient, seats: ManagerRow[]): Promise<Map<string, Person>> {
  const [{ owners }, emails] = await Promise.all([
    shapeOwners(admin, seats, []),
    memberEmails(admin, seats.map((s) => s.consumer_id)),
  ]);
  return new Map(owners.map((o) => [o.consumer_id, { consumer_id: o.consumer_id, name: o.name, email: emails.get(o.consumer_id) ?? null }]));
}

async function placeCards(admin: SupabaseClient, ids: string[]): Promise<PlaceCard[]> {
  if (ids.length === 0) return [];
  const rows = must("places", await readPlaces(admin, "id, name, photos").in("id", ids)) as unknown as { id: string; name: string | null; photos: string[] | null }[];
  const byId = new Map(rows.map((r) => [r.id, { place_id: r.id, name: r.name, photo: r.photos?.[0] ?? null }]));
  return ids.map((id) => byId.get(id) ?? { place_id: id, name: null, photo: null });
}

/** One row per person: the owner, then editors, then viewers. Pure. */
export function teamFrom(seats: Seat[], placeCount: number, known: Map<string, Person>, me: string): TeamPerson[] {
  const byPerson = new Map<string, Seat[]>();
  for (const s of seats) byPerson.set(s.consumer_id, [...(byPerson.get(s.consumer_id) ?? []), s]);
  return [...byPerson].map(([id, own]) => {
    const roles = [...new Set(own.map((s) => s.role))].sort((a, b) => RANK[a] - RANK[b]);
    return {
      ...(known.get(id) ?? { consumer_id: id, name: null, email: null }),
      role: roles[0],
      places: own.length,
      everywhere: roles.length === 1 && own.length === placeCount,
      me: id === me,
    };
  }).sort((a, b) => RANK[a.role] - RANK[b.role]);
}

/** The open invites, one row per email (an invite is kept per place). */
export async function openInvites(admin: SupabaseClient, placeIds: string[]): Promise<(TeamInvite & { ids: string[] })[]> {
  if (placeIds.length === 0) return [];
  const rows = must("place_invites", await admin.from("place_invites").select("id, email, role, created_at").in("place_id", placeIds)
    .is("accepted_at", null).is("revoked_at", null)
    .gt("created_at", new Date(Date.now() - INVITE_DAYS * 86_400_000).toISOString())
    .order("created_at", { ascending: true })) as { id: string; email: string; role: "editor" | "viewer"; created_at: string }[];
  const out = new Map<string, TeamInvite & { ids: string[] }>();
  for (const r of rows) {
    const had = out.get(r.email);
    if (had) {
      had.places += 1;
      had.ids.push(r.id);
    } else out.set(r.email, { email: r.email, role: r.role, created_at: r.created_at, places: 1, ids: [r.id] });
  }
  return [...out.values()];
}

/** The Organization page. */
export async function organizationPage(admin: SupabaseClient, organization: OrganizationRow, placeIds: string[], me: string, manages: boolean) {
  const seats = await liveSeats(admin, placeIds);
  // An organization with no place yet still has its owner.
  const known = await people(admin, seats);
  const [places, invites, owner] = await Promise.all([
    placeCards(admin, placeIds),
    manages ? openInvites(admin, placeIds) : [],
    known.has(organization.owner_id) ? null : memberEmails(admin, [organization.owner_id]),
  ]);
  const members = teamFrom(seats, placeIds.length, known, me);
  if (owner) {
    members.unshift({
      consumer_id: organization.owner_id, name: null, email: owner.get(organization.owner_id) ?? null,
      role: "owner", places: 0, everywhere: true, me: organization.owner_id === me,
    });
  }
  return { places, members, invites: invites.map(({ ids: _ids, ...i }) => i) };
}

/** What the naming step asks about: the caller's own places in no
 *  organization, the organizations they own, and everyone with a seat on any
 *  of those places. */
export async function organizationSetup(admin: SupabaseClient, userId: string) {
  const [ownSeats, ownOrganizations] = await Promise.all([
    admin.from("place_members").select("place_id").eq("consumer_id", userId).eq("role", "owner").is("revoked_at", null),
    admin.from("organizations").select("id, name, owner_id").eq("owner_id", userId).order("created_at"),
  ]);
  const owned = (must("place_members", ownSeats) as { place_id: string }[]).map((r) => r.place_id);
  const organizations = must("organizations", ownOrganizations) as OrganizationRow[];
  const held = organizations.length === 0 ? [] : must(
    "organization_places",
    await admin.from("organization_places").select("place_id, organization_id").in("organization_id", organizations.map((o) => o.id)),
  ) as { place_id: string; organization_id: string }[];
  const inOne = new Set(held.map((h) => h.place_id));
  const loose = owned.filter((id) => !inOne.has(id));
  const seats = await liveSeats(admin, [...loose, ...inOne]);
  const others = seats.filter((s) => s.consumer_id !== userId);
  const known = await people(admin, others);
  return {
    places: await placeCards(admin, loose),
    organizations: organizations.map((o) => ({
      id: o.id,
      name: o.name,
      place_ids: held.filter((h) => h.organization_id === o.id).map((h) => h.place_id),
    })),
    people: [...known.values()],
    seats: others.map((s) => ({ consumer_id: s.consumer_id, place_id: s.place_id, role: s.role })),
  };
}

/** The organizations a Business sign-in sees: the ones they own and the ones
 *  that hold a place they can open; and which one each place is in. */
export async function listOrganizations(admin: SupabaseClient, userId: string, placeIds: string[]) {
  const [own, held] = await Promise.all([
    admin.from("organizations").select("id, name, owner_id").eq("owner_id", userId).order("created_at"),
    placeIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : admin.from("organization_places").select("place_id, organizations!inner(id, name, owner_id)").in("place_id", placeIds),
  ]);
  const byPlace = new Map<string, string>();
  const found = new Map((must("organizations", own) as OrganizationRow[]).map((o) => [o.id, o]));
  for (const row of must("organization_places", held) as unknown as { place_id: string; organizations: OrganizationRow }[]) {
    byPlace.set(row.place_id, row.organizations.id);
    if (!found.has(row.organizations.id)) found.set(row.organizations.id, row.organizations);
  }
  return {
    organizations: [...found.values()].map((o) => ({ id: o.id, name: o.name, owner: o.owner_id === userId })),
    byPlace,
  };
}
