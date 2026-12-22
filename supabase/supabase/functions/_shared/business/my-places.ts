// The places a person owns (MESITA-7554): no organization holds them, the
// owner's seat on place_members does. This reads the Places page: each place
// they own with what waits on it (being taken out, offered to someone), the
// places other people offered them, and who asks to join one of theirs.
//
// A team is one place's (business-team-get), so nothing here reads a team.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "../places/place-read.ts";
import { memberEmails } from "./member-emails.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";

type PlaceCard = { place_id: string; name: string | null; photo: string | null };

function must<T>(what: string, r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
}

/** The places this person owns today, oldest seat first. */
export async function ownedPlaceIds(admin: SupabaseClient, userId: string): Promise<string[]> {
  const rows = must("place_members", await admin.from("place_members").select("place_id").eq("consumer_id", userId).eq("role", "owner")
    .is("revoked_at", null).order("verified_at", { ascending: true })) as { place_id: string }[];
  return [...new Set(rows.map((r) => r.place_id))];
}

async function placeCards(admin: SupabaseClient, ids: string[]): Promise<PlaceCard[]> {
  if (ids.length === 0) return [];
  const rows = must("places", await readPlaces(admin, "id, name, photos").in("id", ids)) as unknown as { id: string; name: string | null; photos: string[] | null }[];
  const byId = new Map(rows.map((r) => [r.id, { place_id: r.id, name: r.name, photo: r.photos?.[0] ?? null }]));
  return ids.map((id) => byId.get(id) ?? { place_id: id, name: null, photo: null });
}

/** An offer of a place, and a request to join, both end after this long. */
const ASK_DAYS = 30;
const sinceAsk = () => new Date(Date.now() - ASK_DAYS * 86_400_000).toISOString();

export type JoinRequest = { id: string; email: string | null; method: "phone_code" | "review"; place_id: string; place: string | null; created_at: string };

/** Who asks to join one of these places, oldest first. */
async function joinRequests(admin: SupabaseClient, placeIds: string[]): Promise<Omit<JoinRequest, "place">[]> {
  if (placeIds.length === 0) return [];
  const rows = must("place_join_requests", await admin.from("place_join_requests").select("id, consumer_id, method, place_id, created_at")
    .in("place_id", placeIds).eq("status", "waiting").gt("created_at", sinceAsk())
    .order("created_at", { ascending: true })) as { id: string; consumer_id: string; method: "phone_code" | "review"; place_id: string; created_at: string }[];
  const emails = await memberEmails(admin, rows.map((r) => r.consumer_id));
  return rows.map(({ consumer_id, ...r }) => ({ ...r, email: emails.get(consumer_id) ?? null }));
}

/** The places that sell credit today: what a transfer to another person pauses. */
async function sellingPlaces(admin: SupabaseClient, placeIds: string[]): Promise<Set<string>> {
  if (placeIds.length === 0) return new Set();
  const rows = must("loyalty_cards_contracts", await admin.from("loyalty_cards_contracts").select("place_id").in("place_id", placeIds).is("ended_at", null));
  return new Set((rows as { place_id: string }[]).map((r) => r.place_id));
}

type Handover = { place_id: string; closing_at: string | null; move_to_email: string | null; move_at: string | null };

async function handovers(admin: SupabaseClient, placeIds: string[]): Promise<Handover[]> {
  if (placeIds.length === 0) return [];
  return must("place_handovers", await admin.from("place_handovers").select("place_id, closing_at, move_to_email, move_at").in("place_id", placeIds)) as Handover[];
}

/** What a place being taken out still owes its guests. */
async function closingPlaces(admin: SupabaseClient, rows: Handover[], livemode: boolean) {
  const closing = rows.filter((r): r is Handover & { closing_at: string } => r.closing_at !== null);
  const states = await Promise.all(closing.map((r) => admin.rpc("commerce_account_state", { p_place_id: r.place_id, p_livemode: livemode })));
  return new Map(closing.map((r, i) => {
    const s = must("commerce_account_state", states[i]) as { status?: string; owed_cents?: number; currency?: string; signed?: boolean } | null;
    // MESITA-7658: the account's status while it must end before the place
    // leaves (place_close holds the rule); null once nothing of it is in the way.
    const commerce = s?.status && s.status !== "settled" && (s.status !== "open" || s.signed === true) ? s.status : null;
    return [r.place_id, { since: r.closing_at, owed_cents: s?.status && s.status !== "settled" ? Number(s.owed_cents ?? 0) : 0, currency: s?.currency ?? null, commerce }];
  }));
}

/** An offer can be accepted from this long after it was made (MESITA-7477). */
const ACCEPT_WAIT_HOURS = 24;
const offerWindow = (offeredAt: string) => {
  const at = new Date(offeredAt).getTime();
  return { opens_at: new Date(at + ACCEPT_WAIT_HOURS * 3_600_000).toISOString(), ends_at: new Date(at + ASK_DAYS * 86_400_000).toISOString() };
};

/** The places of this owner they offered to someone, still open. */
function movingPlaces(rows: Handover[]) {
  const since = Date.parse(sinceAsk());
  return new Map(rows.filter((r): r is Handover & { move_to_email: string; move_at: string } =>
    r.move_to_email !== null && r.move_at !== null && Date.parse(r.move_at) > since
  ).map((r) => [r.place_id, { email: r.move_to_email, offered_at: r.move_at, ...offerWindow(r.move_at) }]));
}

/** What guests hold at a place, and whether that stops its owner offering it. */
export type GuestCredit = { owed_cents: number; currency: string | null; blocked: boolean };

/** Read for the page only: place_transfer reads it again, in its own
 *  transaction, before it decides anything. A failed read is "not known"
 *  (null on the row), never a broken page. */
async function guestCredit(admin: SupabaseClient, placeIds: string[], livemode: boolean): Promise<Map<string, GuestCredit>> {
  if (placeIds.length === 0) return new Map();
  const { data, error } = await admin.rpc("place_guest_credit_batch", { p_place_ids: placeIds, p_livemode: livemode });
  if (error) {
    console.error(`[my-places] place_guest_credit_batch: ${error.message}`);
    return new Map();
  }
  return new Map(((data ?? []) as { place_id: string; owed_cents: number | null; currency: string | null; blocked: boolean | null }[])
    .map((r) => [r.place_id, { owed_cents: Number(r.owed_cents ?? 0), currency: r.currency, blocked: r.blocked === true }]));
}

/** MESITA-7658: the place was told guests reported it (a place_signal_notices
 *  row, written only while the flag place_signal_notice is on) and nobody who
 *  runs it answered yet. A failed read shows nothing and never fails the page. */
async function reportedPlaces(admin: SupabaseClient, placeIds: string[]): Promise<Map<string, { signal: "closed" | "credits"; since: string }>> {
  if (placeIds.length === 0) return new Map();
  const { data, error } = await admin.from("place_signal_notices").select("place_id, signal, sent_at")
    .in("place_id", placeIds).is("answered_open_at", null).order("sent_at", { ascending: false }).limit(200);
  if (error) {
    console.error(`[my-places] place_signal_notices: ${error.message}`);
    return new Map();
  }
  const out = new Map<string, { signal: "closed" | "credits"; since: string }>();
  for (const r of (data ?? []) as { place_id: string; signal: string; sent_at: string }[]) {
    if (!out.has(r.place_id)) out.set(r.place_id, { signal: r.signal === "credits" ? "credits" : "closed", since: r.sent_at });
  }
  return out;
}

export type PlaceOffer = PlaceCard & { from: string | null; offered_at: string; opens_at: string; ends_at: string; owed_cents: number | null; currency: string | null };

/** The places other people offered to this email, oldest first. */
export async function placeOffers(admin: SupabaseClient, email: string | null): Promise<PlaceOffer[]> {
  if (!email) return [];
  const rows = must("place_handovers", await admin.from("place_handovers").select("place_id, owner_id, move_at")
    .eq("move_to_email", email).gt("move_at", sinceAsk()).is("closing_at", null)
    .order("move_at", { ascending: true }).limit(50)) as { place_id: string; owner_id: string; move_at: string }[];
  if (rows.length === 0) return [];
  const [cards, emails, credit] = await Promise.all([
    placeCards(admin, rows.map((r) => r.place_id)),
    memberEmails(admin, rows.map((r) => r.owner_id)),
    guestCredit(admin, rows.map((r) => r.place_id), paymentsLivemode()),
  ]);
  return rows.map((r, i) => {
    const held = credit.get(r.place_id);
    return {
      ...cards[i], from: emails.get(r.owner_id) ?? null, offered_at: r.move_at, ...offerWindow(r.move_at),
      owed_cents: held ? held.owed_cents : null, currency: held?.currency ?? null,
    };
  });
}

/** The Places page: the caller's own places, what waits on each, who asks to
 *  join them and what other people offered the caller. */
export async function myPlacesPage(admin: SupabaseClient, userId: string, email: string | null) {
  const placeIds = await ownedPlaceIds(admin, userId);
  const livemode = paymentsLivemode();
  const [cards, asked, selling, waiting, offers, credit, reported] = await Promise.all([
    placeCards(admin, placeIds),
    joinRequests(admin, placeIds),
    sellingPlaces(admin, placeIds),
    handovers(admin, placeIds),
    placeOffers(admin, email),
    guestCredit(admin, placeIds, livemode),
    reportedPlaces(admin, placeIds),
  ]);
  const closing = await closingPlaces(admin, waiting, livemode);
  const moving = movingPlaces(waiting);
  return {
    places: cards.map((p) => ({ ...p, sells: selling.has(p.place_id), closing: closing.get(p.place_id) ?? null, move: moving.get(p.place_id) ?? null, credit: credit.get(p.place_id) ?? null, reported: reported.get(p.place_id) ?? null })),
    requests: asked.map((r): JoinRequest => ({ ...r, place: cards.find((p) => p.place_id === r.place_id)?.name ?? null })),
    offers,
  };
}
