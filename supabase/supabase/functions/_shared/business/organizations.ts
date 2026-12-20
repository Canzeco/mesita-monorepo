// Organizations (MESITA-7443, MESITA-7469): every person has one, made by
// itself and named after them, and it holds the places they own.
//
// An organization is never a way in. place_members is the only table a guard
// reads, so `organizationRole` below decides who may see and manage the
// organization itself, and nothing about any place. It holds no money either.
//
// The team is the live seats on the organization's places, read here as one
// row per person. Every write is one SQL function; a trigger files each place
// in its owner's organization, so a place that changes hands changes it too.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { checkSuperAdmin } from "../core/auth-super-admin.ts";
import { readPlaces } from "../places/place-read.ts";
import { memberEmails } from "./member-emails.ts";
import { INVITE_DAYS } from "./place-invites.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow, type SeatRole, shapeOwners } from "./place-access.ts";

export type OrganizationRow = {
  id: string;
  name: string;
  owner_id: string;
  /** Its logo's address; null draws the initials (MESITA-7537). */
  logo: string | null;
  /** When its name was last saved; null while it has the name it was made with (MESITA-7552). */
  named_at: string | null;
};
const ORGANIZATION_COLUMNS = "id, name, owner_id, logo, named_at";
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
  return must("organizations", await admin.from("organizations").select(ORGANIZATION_COLUMNS).eq("id", id).maybeSingle()) as OrganizationRow | null;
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

/** An offer of a place, and a request to join, both end after this long. */
const ASK_DAYS = 30;
const sinceAsk = () => new Date(Date.now() - ASK_DAYS * 86_400_000).toISOString();

export type JoinRequest = { id: string; email: string | null; method: "phone_code" | "review"; place_id: string; place: string | null; created_at: string };

/** Who asks to join, over the organization's places, oldest first. */
async function joinRequests(admin: SupabaseClient, placeIds: string[]): Promise<Omit<JoinRequest, "place">[]> {
  if (placeIds.length === 0) return [];
  const rows = must("place_join_requests", await admin.from("place_join_requests").select("id, consumer_id, method, place_id, created_at")
    .in("place_id", placeIds).eq("status", "waiting").gt("created_at", sinceAsk())
    .order("created_at", { ascending: true })) as { id: string; consumer_id: string; method: "phone_code" | "review"; place_id: string; created_at: string }[];
  const emails = await memberEmails(admin, rows.map((r) => r.consumer_id));
  return rows.map(({ consumer_id, ...r }) => ({ ...r, email: emails.get(consumer_id) ?? null }));
}

/** The places that sell credit today: what a move to another person pauses. */
async function sellingPlaces(admin: SupabaseClient, placeIds: string[]): Promise<Set<string>> {
  if (placeIds.length === 0) return new Set();
  const rows = must("loyalty_cards_contracts", await admin.from("loyalty_cards_contracts").select("place_id").in("place_id", placeIds).is("ended_at", null));
  return new Set((rows as { place_id: string }[]).map((r) => r.place_id));
}

/** What a place being taken out still owes its guests. */
async function closingPlaces(admin: SupabaseClient, organizationId: string, livemode: boolean) {
  const rows = must("organization_places", await admin.from("organization_places").select("place_id, closing_at").eq("organization_id", organizationId)
    .not("closing_at", "is", null)) as { place_id: string; closing_at: string }[];
  const states = await Promise.all(rows.map((r) => admin.rpc("commerce_account_state", { p_place_id: r.place_id, p_livemode: livemode })));
  return new Map(rows.map((r, i) => {
    const s = must("commerce_account_state", states[i]) as { status?: string; owed_cents?: number; currency?: string } | null;
    return [r.place_id, { since: r.closing_at, owed_cents: s?.status && s.status !== "settled" ? Number(s.owed_cents ?? 0) : 0, currency: s?.currency ?? null }];
  }));
}

/** The person's one organization, made now if they have none (MESITA-7469).
 *  Null: they have no consumers row. */
export async function ensureOrganization(admin: SupabaseClient, userId: string): Promise<string | null> {
  return must("organization_ensure", await admin.rpc("organization_ensure", { p_owner: userId })) as string | null;
}

/** An offer can be accepted from this long after it was made (MESITA-7477). */
const ACCEPT_WAIT_HOURS = 24;
const offerWindow = (offeredAt: string) => {
  const at = new Date(offeredAt).getTime();
  return { opens_at: new Date(at + ACCEPT_WAIT_HOURS * 3_600_000).toISOString(), ends_at: new Date(at + ASK_DAYS * 86_400_000).toISOString() };
};

/** What guests hold at a place, and whether that stops its owner offering it. */
export type GuestCredit = { owed_cents: number; currency: string | null; blocked: boolean };

/** Read for the page only: organization_place_move reads it again, in its own
 *  transaction, before it decides anything. A failed read is "not known"
 *  (null on the row), never a broken page. */
async function guestCredit(admin: SupabaseClient, placeIds: string[], livemode: boolean): Promise<Map<string, GuestCredit>> {
  if (placeIds.length === 0) return new Map();
  const { data, error } = await admin.rpc("place_guest_credit_batch", { p_place_ids: placeIds, p_livemode: livemode });
  if (error) {
    console.error(`[organizations] place_guest_credit_batch: ${error.message}`);
    return new Map();
  }
  return new Map(((data ?? []) as { place_id: string; owed_cents: number | null; currency: string | null; blocked: boolean | null }[])
    .map((r) => [r.place_id, { owed_cents: Number(r.owed_cents ?? 0), currency: r.currency, blocked: r.blocked === true }]));
}

export type PlaceOffer = PlaceCard & { from: string | null; offered_at: string; opens_at: string; ends_at: string; owed_cents: number | null; currency: string | null };

/** The places other people offered to this email, oldest first. */
export async function placeOffers(admin: SupabaseClient, email: string | null): Promise<PlaceOffer[]> {
  if (!email) return [];
  const rows = must("organization_places", await admin.from("organization_places").select("place_id, move_at, organizations!inner(owner_id)")
    .eq("move_to_email", email).gt("move_at", sinceAsk()).is("closing_at", null)
    .order("move_at", { ascending: true }).limit(50)) as unknown as { place_id: string; move_at: string; organizations: { owner_id: string } }[];
  if (rows.length === 0) return [];
  const [cards, emails, credit] = await Promise.all([
    placeCards(admin, rows.map((r) => r.place_id)),
    memberEmails(admin, rows.map((r) => r.organizations.owner_id)),
    guestCredit(admin, rows.map((r) => r.place_id), paymentsLivemode()),
  ]);
  return rows.map((r, i) => {
    const held = credit.get(r.place_id);
    return {
      ...cards[i], from: emails.get(r.organizations.owner_id) ?? null, offered_at: r.move_at, ...offerWindow(r.move_at),
      owed_cents: held ? held.owed_cents : null, currency: held?.currency ?? null,
    };
  });
}

/** The places of this organization its owner offered to someone. */
async function movingPlaces(admin: SupabaseClient, organizationId: string) {
  const rows = must("organization_places", await admin.from("organization_places").select("place_id, move_to_email, move_at").eq("organization_id", organizationId)
    .not("move_to_email", "is", null).gt("move_at", sinceAsk())) as { place_id: string; move_to_email: string; move_at: string }[];
  return new Map(rows.map((r) => [r.place_id, { email: r.move_to_email, offered_at: r.move_at, ...offerWindow(r.move_at) }]));
}

/** The Organization page. `myEmail`: the caller's own, to read what they were offered. */
export async function organizationPage(
  admin: SupabaseClient,
  organization: OrganizationRow,
  placeIds: string[],
  me: string,
  manages: boolean,
  myEmail: string | null = null,
) {
  const seats = await liveSeats(admin, placeIds);
  // An organization with no place yet still has its owner.
  const known = await people(admin, seats);
  const [cards, invites, asked, selling, closing, moving, offers, owner, credit] = await Promise.all([
    placeCards(admin, placeIds),
    manages ? openInvites(admin, placeIds) : [],
    manages ? joinRequests(admin, placeIds) : [],
    manages ? sellingPlaces(admin, placeIds) : new Set<string>(),
    closingPlaces(admin, organization.id, paymentsLivemode()),
    manages ? movingPlaces(admin, organization.id) : new Map<string, { email: string; offered_at: string; opens_at: string; ends_at: string }>(),
    organization.owner_id === me ? placeOffers(admin, myEmail) : [],
    known.has(organization.owner_id) ? null : memberEmails(admin, [organization.owner_id]),
    manages ? guestCredit(admin, placeIds, paymentsLivemode()) : new Map<string, GuestCredit>(),
  ]);
  const members = teamFrom(seats, placeIds.length, known, me);
  if (owner) {
    members.unshift({
      consumer_id: organization.owner_id, name: null, email: owner.get(organization.owner_id) ?? null,
      role: "owner", places: 0, everywhere: true, me: organization.owner_id === me,
    });
  }
  return {
    places: cards.map((p) => ({ ...p, sells: selling.has(p.place_id), closing: closing.get(p.place_id) ?? null, move: moving.get(p.place_id) ?? null, credit: credit.get(p.place_id) ?? null })),
    members,
    invites: invites.map(({ ids: _ids, ...i }) => i),
    requests: asked.map((r): JoinRequest => ({ ...r, place: cards.find((p) => p.place_id === r.place_id)?.name ?? null })),
    offers,
  };
}

/** The organizations a Business sign-in sees: their own, made now if they had
 *  none (MESITA-7469), and the ones that hold a place they can open; and which
 *  one each place is in. */
export async function listOrganizations(admin: SupabaseClient, userId: string, placeIds: string[], email: string | null = null) {
  await ensureOrganization(admin, userId);
  const [own, held, offers] = await Promise.all([
    admin.from("organizations").select(ORGANIZATION_COLUMNS).eq("owner_id", userId),
    placeIds.length === 0
      ? Promise.resolve({ data: [], error: null })
      : admin.from("organization_places").select(`place_id, organizations!inner(${ORGANIZATION_COLUMNS})`).in("place_id", placeIds),
    placeOffers(admin, email),
  ]);
  const byPlace = new Map<string, string>();
  const found = new Map((must("organizations", own) as OrganizationRow[]).map((o) => [o.id, o]));
  for (const row of must("organization_places", held) as unknown as { place_id: string; organizations: OrganizationRow }[]) {
    byPlace.set(row.place_id, row.organizations.id);
    if (!found.has(row.organizations.id)) found.set(row.organizations.id, row.organizations);
  }
  return {
    organizations: [...found.values()].map((o) => ({
      id: o.id,
      name: o.name,
      logo: o.logo,
      owner: o.owner_id === userId,
      /** MESITA-7469: someone offered the caller a place; their own organization's page shows it. */
      offered: o.owner_id === userId && offers.length > 0,
      /** MESITA-7552: false on your own until you save its name; Mesita Business asks for it at sign-up. */
      named: o.named_at !== null,
    })),
    byPlace,
  };
}
