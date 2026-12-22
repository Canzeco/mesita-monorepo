// Rewards, the visits card: what the doors read and answer (MESITA-7703).
//
// The rules live in the database (MESITA-7702): reward_visit counts one visit
// a day and nothing on a full card, reward_redeem starts the next cycle with
// the place's number as it is then. These functions call them and shape the
// answers; none of them writes a Rewards table itself.
//
// Every door asks `capabilityRefusal(admin, "rewards")` first (the switch on
// Admin › Capabilities, off until Pato turns it on). docs/rewards/.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readPlaces } from "../places/place-read.ts";
import { readGuestNames } from "./guests.ts";
import { cardCodeUrl, mintCardCode, placeCardUrl } from "./card-code.ts";

export const VISITS_TO_FILL = [5, 8, 10] as const;
export const REWARD_LINE_MAX = 60;
const DEFAULT_VISITS_TO_FILL = 5;

export type Rpc = Pick<SupabaseClient, "rpc">;

/** One reward_* function's answer: `{ outcome, … }`. A failed call throws. */
export async function callRewardRpc(admin: Rpc, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  if (!data || typeof data !== "object") throw new Error(`${fn}: no answer`);
  return data as Record<string, unknown>;
}

// ── The place and its settings ─────────────────────────────────────────────

export type RewardPlace = { id: string; name: string | null; slug: string | null; photo: string | null; premier: boolean };

export async function readRewardPlace(admin: SupabaseClient, placeId: string): Promise<RewardPlace | null> {
  const { data, error } = await readPlaces(admin, "id, name, slug, profile_photo, premier_tier").eq("id", placeId).maybeSingle();
  if (error) throw new Error(`reward_place_read: ${error.message}`);
  if (!data) return null;
  const r = data as { id: string; name?: string | null; slug?: string | null; profile_photo?: string | null; premier_tier?: number | null };
  return { id: r.id, name: r.name ?? null, slug: r.slug ?? null, photo: r.profile_photo ?? null, premier: Number(r.premier_tier ?? 0) >= 1 };
}

export type RewardSettings = {
  /** False until the owner has saved once: the values are then the defaults. */
  saved: boolean;
  enabled: boolean;
  visits_to_fill: number;
  reward_line: string | null;
  nearby_notice: boolean;
};

export function settingsFrom(row: Record<string, unknown> | null): RewardSettings {
  if (!row) return { saved: false, enabled: false, visits_to_fill: DEFAULT_VISITS_TO_FILL, reward_line: null, nearby_notice: true };
  return {
    saved: true,
    enabled: row.enabled === true,
    visits_to_fill: Number(row.visits_to_fill),
    reward_line: typeof row.reward_line === "string" ? row.reward_line : null,
    nearby_notice: row.nearby_notice !== false,
  };
}

export async function readRewardSettings(admin: SupabaseClient, placeId: string): Promise<RewardSettings> {
  const { data, error } = await admin.from("place_rewards").select("enabled, visits_to_fill, reward_line, nearby_notice").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_rewards_read: ${error.message}`);
  return settingsFrom(data as Record<string, unknown> | null);
}

/** "Powered by Mesita" sits under the QR unless the place is Premier and
 *  Premier is on (a hidden Premier gives no perk). Pure. */
export function poweredBy(place: Pick<RewardPlace, "premier">, premierOn: boolean): boolean {
  return !(place.premier && premierOn);
}

// ── What the owner saves ───────────────────────────────────────────────────

export type SettingsInput = { visits_to_fill: number; enabled: boolean; reward_line: string | null; nearby_notice: boolean };

/** The owner's save, checked before the database checks it again. The line is
 *  optional and empty by default; spaces alone are no line. Pure. */
export function readSettingsInput(body: Record<string, unknown>): { ok: true; input: SettingsInput } | { ok: false; code: string; error: string } {
  const n = body.visits_to_fill;
  if (typeof n !== "number" || !(VISITS_TO_FILL as readonly number[]).includes(n)) {
    return { ok: false, code: "bad_number", error: "Pick 5, 8 or 10 visits" };
  }
  if (typeof body.enabled !== "boolean") return { ok: false, code: "bad_switch", error: "enabled must be true or false" };
  const notice = body.nearby_notice;
  if (notice !== undefined && typeof notice !== "boolean") return { ok: false, code: "bad_switch", error: "nearby_notice must be true or false" };
  const raw = body.reward_line;
  if (raw != null && typeof raw !== "string") return { ok: false, code: "bad_line", error: "reward_line must be text" };
  const line = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if ([...line].length > REWARD_LINE_MAX) return { ok: false, code: "line_too_long", error: `Keep the reward under ${REWARD_LINE_MAX} characters` };
  return { ok: true, input: { visits_to_fill: n, enabled: body.enabled, reward_line: line || null, nearby_notice: notice !== false } };
}

export type Stats = { members: number; visits: number; cards_filled: number; rewards_given: number };

export function statsFrom(r: Record<string, unknown>): Stats {
  return {
    members: Number(r.members ?? 0),
    visits: Number(r.visits ?? 0),
    cards_filled: Number(r.cards_filled ?? 0),
    rewards_given: Number(r.rewards_given ?? 0),
  };
}

/** Business › Rewards: the settings, the four numbers and the printed QR's address. */
export async function readBusinessRewards(admin: SupabaseClient, place: RewardPlace, premierOn: boolean) {
  const [settings, stats] = await Promise.all([
    readRewardSettings(admin, place.id),
    callRewardRpc(admin, "reward_place_stats", { p_place_id: place.id }),
  ]);
  return {
    place: { id: place.id, name: place.name, photo: place.photo },
    settings,
    stats: statsFrom(stats),
    card_url: placeCardUrl(place.id),
    powered_by: poweredBy(place, premierOn),
  };
}

// ── Members ────────────────────────────────────────────────────────────────

export type MembershipRow = {
  id: string;
  place_id: string;
  consumer_id: string;
  visits: number;
  visits_to_fill: number;
  cycle: number;
  last_visit_day: string | null;
  full_at: string | null;
  code_epoch: number;
  joined_at: string;
  left_at: string | null;
};

export const MEMBERSHIP_COLUMNS = "id, place_id, consumer_id, visits, visits_to_fill, cycle, last_visit_day, full_at, code_epoch, joined_at, left_at";
export const MEMBERS_PAGE = 100;

/** "Ana G.": a first name and one initial, as much as a card list needs. Pure. */
export function memberName(first: unknown, last: unknown): string | null {
  const f = typeof first === "string" ? first.trim() : "";
  const l = typeof last === "string" ? last.trim() : "";
  if (!f) return null;
  return l ? `${f} ${[...l][0].toUpperCase()}.` : f;
}

/** The place's members, newest card activity first, a page at a time. */
export async function listMembers(admin: SupabaseClient, placeId: string, offset: number) {
  const { data, error } = await admin.from("reward_memberships").select(`${MEMBERSHIP_COLUMNS}, updated_at`)
    .eq("place_id", placeId).is("left_at", null)
    .order("updated_at", { ascending: false }).order("id", { ascending: true })
    .range(offset, offset + MEMBERS_PAGE);
  if (error) throw new Error(`reward_members_read: ${error.message}`);
  const rows = (data ?? []) as MembershipRow[];
  const page = rows.slice(0, MEMBERS_PAGE);
  const names = await readGuestNames(admin, page.map((m) => m.consumer_id));
  return {
    members: page.map((m) => ({
      id: m.id,
      name: memberName(names.get(m.consumer_id)?.first_name, names.get(m.consumer_id)?.last_name),
      visits: m.visits,
      visits_to_fill: m.visits_to_fill,
      cycle: m.cycle,
      full: m.full_at !== null,
      last_visit_day: m.last_visit_day,
      joined_at: m.joined_at,
    })),
    next_offset: rows.length > MEMBERS_PAGE ? offset + MEMBERS_PAGE : null,
  };
}

// ── The guest's card ───────────────────────────────────────────────────────

export async function readMembership(admin: SupabaseClient, by: { id: string } | { placeId: string; consumerId: string }): Promise<MembershipRow | null> {
  const q = admin.from("reward_memberships").select(MEMBERSHIP_COLUMNS);
  const { data, error } = "id" in by
    ? await q.eq("id", by.id).maybeSingle()
    : await q.eq("place_id", by.placeId).eq("consumer_id", by.consumerId).maybeSingle();
  if (error) throw new Error(`reward_membership_read: ${error.message}`);
  return (data as MembershipRow | null) ?? null;
}

/** The card as its guest sees it: N of M and the one QR. */
export async function memberView(secret: string, m: MembershipRow) {
  const code = await mintCardCode(secret, m.id, m.code_epoch);
  return {
    visits: m.visits,
    visits_to_fill: m.visits_to_fill,
    cycle: m.cycle,
    full: m.full_at !== null,
    joined_at: m.joined_at,
    code,
    url: cardCodeUrl(code),
  };
}

/** Is there a card to show? An open card always; a switched-off one only to
 *  a member whose card is full, because what was earned is owed. Pure. */
export function cardShown(settings: Pick<RewardSettings, "enabled">, m: Pick<MembershipRow, "left_at" | "full_at"> | null): boolean {
  if (settings.enabled) return true;
  return m !== null && m.left_at === null && m.full_at !== null;
}

/** What joining needs from the profile: a first name and a year of birth
 *  (the age floor is consumer-profile-update's). Never sex, never Instagram. Pure. */
export function profileMissing(c: { first_name?: unknown; birth_year?: unknown } | null): ("first_name" | "birth_year")[] {
  const out: ("first_name" | "birth_year")[] = [];
  if (!c || typeof c.first_name !== "string" || !c.first_name.trim()) out.push("first_name");
  if (!c || typeof c.birth_year !== "number") out.push("birth_year");
  return out;
}
