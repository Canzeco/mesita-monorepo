// Limits in the admin console (MESITA-5736; Genesis M3, point 24): each limit
// is a number Pato can edit, and every time one is hit is logged. The table,
// limit_take and the hit log are MESITA-5708 (_shared/core/limits.ts); this
// module is the two super-admin doors onto them.
//
//   listLimitsForAdmin   admin-limits-list: every limit in LIMITS with its
//                        plain-English name, its number, its window, whether
//                        it is on, when it was last changed, the highest
//                        number the console may set, the hits in the last
//                        24 hours and 7 days, and the last 50 hits of all
//                        limits (key, time, the subject as stored: an id or a
//                        hash, never a phone number).
//   setLimitForAdmin     admin-limit-set: changes one limit's number, or
//                        switches it on or off, only while the row is still
//                        the version the page read (its updated_at); a stale
//                        stamp is 409. The number is a whole number from 1 to
//                        the key's ceiling; anything else is 400. The window
//                        is not editable. Each change is one row in
//                        admin_operator_events naming the admin, the limit,
//                        and the old and new number.
//
// limit_take reads app_limits on every take, so a number saved here is the
// number the next take counts against. reservations_per_guest_month is read by
// each booking and change (_shared/reservations/reservation-cap.ts), as fresh.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { isLimitKey, LIMIT_KEYS, type LimitInfo, LIMITS, type LimitKey } from "../core/limits.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { configConflict, isIsoTimestamp } from "./write-config.ts";

const SOURCE = "admin-limit-set";

/** The highest number the console may set per key: well above any honest
 *  use, so a typo of an extra zero or two cannot switch a limit off in
 *  effect. Lower bound is 1 for every key (app_limits_max_positive). */
export const LIMIT_CEILINGS: Record<LimitKey, number> = {
  voucher_buys_per_guest_day: 1000,
  quick_checkout_starts_per_address_hour: 1000,
  voucher_link_claims_per_account_day: 1000,
  pay_bill_checkouts_per_guest_hour: 1000,
  sign_in_codes_per_phone_hour: 100,
  sign_in_codes_per_day: 100000,
  partner_code_checks_per_session: 1000,
  credit_requests_per_place_month: 100,
  place_notices_per_place_week: 100,
  free_test_adds_per_day: 200,
  google_suggests_per_caller_hour: 10000,
  reverse_geocodes_per_caller_hour: 5000,
  ask_turns_per_member_day: 1000,
  ask_turns_per_visitor_day: 200,
  ask_turns_visitors_day: 20000,
  premier_ad_records_per_caller_day: 10000,
  anonymous_views_per_address_place_hour: 1000,
  impression_batches_per_caller_hour: 10000,
  share_opens_per_caller_hour: 5000,
  reward_scans_per_card_hour: 500,
  reward_gives_per_card_hour: 500,
  contact_messages_per_caller_hour: 100,
  inbound_calls_per_caller_day: 100,
  reservations_per_guest_month: 100,
};

/** How many of the newest hits the list carries. */
const RECENT_HITS = 50;

const DAY_MS = 86_400_000;

/** "Voucher purchases per guest": the window is the number's, beside it. */
function limitName(key: LimitKey): string {
  return `${LIMITS[key].counts} per ${LIMITS[key].per}`;
}

/** The words for a window that is not a rolling one ("calendar month"). */
function limitWindow(key: LimitKey): string | null {
  const info: LimitInfo = LIMITS[key];
  return info.window ?? null;
}

export type LimitRow = { key: string; max: number; window_seconds: number; enabled: boolean; updated_at: string };

export type AdminLimit = {
  key: LimitKey;
  name: string;
  /** null when the key has no row yet: limit_take then allows everything. */
  max: number | null;
  window_seconds: number | null;
  /** Said in the window's place when the count is not a rolling one. */
  window: string | null;
  enabled: boolean | null;
  updated_at: string | null;
  ceiling: number;
  hits_24h: number;
  hits_7d: number;
};

type AdminLimitHit = { key: string; at: string; subject: string };

/** Every key in LIMITS, in LIMITS' order, with its row and its hit counts.
 *  A row whose key is not in LIMITS is not a limit and is left out. */
function foldLimits(
  rows: LimitRow[],
  counts: Record<string, { day: number; week: number }>,
): AdminLimit[] {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return LIMIT_KEYS.map((key) => {
    const row = byKey.get(key);
    return {
      key,
      name: limitName(key),
      max: row?.max ?? null,
      window_seconds: row?.window_seconds ?? null,
      window: limitWindow(key),
      enabled: row?.enabled ?? null,
      updated_at: row?.updated_at ?? null,
      ceiling: LIMIT_CEILINGS[key],
      hits_24h: counts[key]?.day ?? 0,
      hits_7d: counts[key]?.week ?? 0,
    };
  });
}

async function countHits(admin: SupabaseClient, key: LimitKey, sinceIso: string): Promise<number> {
  const { count, error } = await admin.from("app_limit_hits")
    .select("id", { count: "exact", head: true })
    .eq("key", key).gte("at", sinceIso);
  if (error) throw new Error(`app_limit_hits: ${error.message}`);
  return count ?? 0;
}

export async function listLimitsForAdmin(admin: SupabaseClient, now: number = Date.now()): Promise<Response> {
  const day = new Date(now - DAY_MS).toISOString();
  const week = new Date(now - 7 * DAY_MS).toISOString();
  try {
    const [rowsRes, hitsRes, ...tallies] = await Promise.all([
      admin.from("app_limits").select("key, max, window_seconds, enabled, updated_at"),
      admin.from("app_limit_hits").select("key, subject, at").order("at", { ascending: false }).order("id", { ascending: false }).limit(RECENT_HITS),
      ...LIMIT_KEYS.flatMap((key) => [countHits(admin, key, day), countHits(admin, key, week)]),
    ]);
    if (rowsRes.error) return json({ ok: false, error: `app_limits: ${rowsRes.error.message}` }, 500);
    if (hitsRes.error) return json({ ok: false, error: `app_limit_hits: ${hitsRes.error.message}` }, 500);
    const counts: Record<string, { day: number; week: number }> = {};
    LIMIT_KEYS.forEach((key, i) => counts[key] = { day: tallies[2 * i] as number, week: tallies[2 * i + 1] as number });
    const hits = ((hitsRes.data ?? []) as AdminLimitHit[]).map((h) => ({ key: h.key, at: h.at, subject: h.subject }));
    return json({ ok: true, limits: foldLimits((rowsRes.data ?? []) as LimitRow[], counts), hits, hitsCap: RECENT_HITS });
  } catch (err) {
    return json({ ok: false, error: errorMessage(err) }, 500);
  }
}

type LimitSet = { key: LimitKey; max?: number; enabled?: boolean; updatedAt: string };

const SET_FIELDS = new Set(["key", "max", "enabled", "updated_at"]);

/** The body of admin-limit-set, or the reason it is refused. Pure. */
export function readLimitSet(body: Record<string, unknown>): { ok: true; set: LimitSet } | { ok: false; error: string } {
  const extra = Object.keys(body).filter((k) => !SET_FIELDS.has(k));
  if (extra.includes("window_seconds")) return { ok: false, error: "The window is not editable" };
  if (extra.length) return { ok: false, error: `Unknown field: ${extra.sort().join(", ")}` };
  const { key, max, enabled, updated_at: updatedAt } = body;
  if (!isLimitKey(key)) return { ok: false, error: `key must be one of ${LIMIT_KEYS.join(", ")}` };
  if (typeof updatedAt !== "string" || !isIsoTimestamp(updatedAt)) {
    return { ok: false, error: "updated_at must be the limit's updated_at the page read" };
  }
  if (max === undefined && enabled === undefined) return { ok: false, error: "Send max, enabled, or both" };
  const ceiling = LIMIT_CEILINGS[key];
  if (max !== undefined && (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > ceiling)) {
    return { ok: false, error: `max must be a whole number from 1 to ${ceiling}` };
  }
  if (enabled !== undefined && typeof enabled !== "boolean") return { ok: false, error: "enabled must be true or false" };
  return {
    ok: true,
    set: { key, updatedAt, ...(max !== undefined ? { max } : {}), ...(enabled !== undefined ? { enabled } : {}) },
  };
}

/** The admin as the log names them: the Google name, else the email. */
function adminName(user: Pick<AuthedUser, "email" | "raw">): string {
  const meta = (user.raw?.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
  for (const v of [meta.full_name, meta.name]) if (typeof v === "string" && v.trim()) return v.trim();
  return user.email ?? "An admin";
}

const onOff = (b: boolean) => (b ? "on" : "off");

/** The activity line: "Limit Voucher purchases per guest: 10 → 20, by Pato". */
export function limitChangeLine(key: LimitKey, before: Pick<LimitRow, "max" | "enabled">, after: Pick<LimitRow, "max" | "enabled">, who: string): string {
  const bits: string[] = [];
  if (before.max !== after.max) bits.push(`${before.max} → ${after.max}`);
  if (before.enabled !== after.enabled) bits.push(`${onOff(before.enabled)} → ${onOff(after.enabled)}`);
  return `Limit ${limitName(key)}: ${bits.join(", ")}, by ${who}`;
}

const COLUMNS = "key, max, window_seconds, enabled, updated_at";

export async function setLimitForAdmin(
  admin: SupabaseClient,
  actor: Pick<AuthedUser, "id" | "email" | "raw">,
  body: Record<string, unknown>,
): Promise<Response> {
  const read = readLimitSet(body);
  if (!read.ok) return json({ ok: false, code: "bad_request", error: read.error }, 400);
  const { key, max, enabled, updatedAt } = read.set;

  const { data: current, error: readErr } = await admin.from("app_limits").select(COLUMNS).eq("key", key).maybeSingle();
  if (readErr) return json({ ok: false, error: `app_limits: ${readErr.message}` }, 500);
  if (!current) return json({ ok: false, code: "not_found", error: "That limit has no row yet" }, 404);
  const before = current as LimitRow;

  const patch: Partial<Pick<LimitRow, "max" | "enabled">> = {};
  if (max !== undefined && max !== before.max) patch.max = max;
  if (enabled !== undefined && enabled !== before.enabled) patch.enabled = enabled;

  // Nothing to change: no write, no log line, but a stale page still learns it is stale.
  if (Object.keys(patch).length === 0) {
    if (Date.parse(before.updated_at) !== Date.parse(updatedAt)) return configConflict("The limit changed since the page read it: reload");
    return json({ ok: true, limit: before, changed: false });
  }

  // Only the version the page read is changed: of two saves from one read,
  // one wins and the other matches nothing and is 409.
  const { data: saved, error: updErr } = await admin.from("app_limits")
    .update(patch).eq("key", key).eq("updated_at", updatedAt)
    .select(COLUMNS).maybeSingle();
  if (updErr) return json({ ok: false, error: `app_limits: ${updErr.message}` }, 500);
  if (!saved) return configConflict("The limit changed since the page read it: reload");
  const after = saved as LimitRow;

  const who = adminName(actor);
  await recordAdminOperatorEvent(admin, {
    verb: "update",
    outcome: "succeeded",
    actorUserId: actor.id,
    source: SOURCE,
    detail: {
      action: limitChangeLine(key, before, after, who),
      kind: "limit_set",
      key,
      admin: who,
      before: { max: before.max, enabled: before.enabled },
      after: { max: after.max, enabled: after.enabled },
    },
  });
  console.log("limit_set", JSON.stringify({ key, by: actor.id, before: before.max, after: after.max, enabled: after.enabled }));
  return json({ ok: true, limit: after, changed: true });
}
