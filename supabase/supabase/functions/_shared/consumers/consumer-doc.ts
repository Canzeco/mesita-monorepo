// The consumer aggregate — validator + THE write door (MESITA-1247, "Mesita
// as documents" §C, item 1 of 6). Picked as the FIRST aggregate to route
// because its write surface is the smallest and most bounded of the six:
// 7 call sites across 6 Edge Functions + 1 shared helper, against
// reservations (10+ files, one with 15+ update sites) and
// visit_tickets (17 files) — see the MESITA-1247 report for the full count
// per aggregate. place/projects/profiles is bigger still (16 files, 29 write
// sites); config and vocab are explicitly out of scope for this issue.
//
// THE TWO-BELT PATTERN (StampableCrenupStep, crenup-report.ts):
//   Belt 1 — TypeScript. ConsumerWriteArgs.patch IS ConsumerPatch (a closed
//     key set), not Record<string, unknown> — a misspelled or retired field
//     name fails to compile at every call site that builds the patch as a
//     typed literal or variable. This belt only holds until a caller casts
//     past it (e.g. `as ConsumerPatch` on raw HTTP JSON) — which is exactly
//     what belt 2 exists for.
//   Belt 2 — runtime. validateConsumerPatch re-checks the same closed key
//     set (HTTP JSON has no compiler) plus the shape invariants below. A
//     malformed patch never reaches Postgres — it just doesn't write, the
//     same rule crenup-report.ts enforces for a piece a run didn't buy.
//
// THE INVARIANTS, and why each is real (not invented):
//   - code, if set, is "0000-0000" — the exact DB CHECK
//     (consumers_code_format_check, 20260602130000).
//   - sex, if set, is 'male' | 'female' | 'other' — the DB CHECK matches.
//   - the five instagram_* fields take null only: nothing saves a guest's
//     Instagram (MESITA-8233), and closing an account erases it.
//   - deleted_at, if set, is a timestamp string or null — MESITA-1250:
//     deletion is a state. Only `_shared/consumers/delete-history-free.ts` writes it.
//
// birthday format, avatar_url's bucket/path shape, and the age gate are
// deliberately NOT here — they are HTTP-input business rules that need
// context this validator doesn't have (today's date, the caller's userId),
// and _shared/consumers/update-profile-fields.ts already owns
// them. This validator checks the STORED SHAPE only.

import type { SocialFacts } from "../social/social-level.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type ConsumerPatch, type GuestLocale, guestLocaleOf, validateConsumerPatch } from "./consumer-doc-patch.ts";
import { splitPatch } from "./consumer-instagram.ts";

// ── writeConsumer — THE write door ─────────────────────────────────────────

type ConsumerWriteResult =
  | { ok: true; row: Record<string, unknown> | null; count?: number }
  | { ok: false; error: string; code?: string };

type ConsumerWriteArgs =
  | { mode: "insert"; id: string; patch: ConsumerPatch; select?: string }
  | {
    mode: "update";
    id: string;
    patch: ConsumerPatch;
    select?: string;
    /** MESITA-5233: write only while these columns still hold these values
     *  (null = is null). The result's `count` says whether the row matched. */
    match?: Record<string, string | boolean | null>;
  };

/**
 * THE consumer write door. Every insert/update against public.consumers in
 * the codebase goes through this — it is the only place a patch is checked
 * against the aggregate's shape, closed key set, and invariants before
 * Postgres ever sees it. `select`, when given, re-reads exactly those
 * columns after the write (matching what each call site already needed);
 * omitted, the write is fire-and-check-error, same as most existing sites.
 */
export async function writeConsumer(
  admin: SupabaseClient,
  args: ConsumerWriteArgs,
): Promise<ConsumerWriteResult> {
  const validated = validateConsumerPatch(args.patch);
  if (!validated.ok) {
    return { ok: false, error: validated.error, code: validated.code };
  }
  // MESITA-5507: the Instagram fields are written to consumer_instagram.
  // MESITA-6169: both halves go to one SQL function, one transaction.
  const { consumer, instagram } = splitPatch(validated.patch);
  const match: Record<string, unknown> = args.mode === "update" ? args.match ?? {} : {};

  const nothingToWrite = Object.keys(consumer).length === 0 && Object.keys(instagram).length === 0 &&
    Object.keys(match).length === 0;
  let count = 0;
  if (args.mode === "insert" || !nothingToWrite) {
    const { data, error } = await admin.rpc("consumer_write", {
      p_mode: args.mode,
      p_id: args.id,
      p_consumer: consumer,
      p_instagram: instagram,
      p_match: match,
    });
    if (error) return { ok: false, error: error.message, code: error.code };
    count = typeof data === "number" ? data : 0;
  }
  if (args.mode === "update" && args.match) return { ok: true, row: null, count };

  if (!args.select) return { ok: true, row: null };
  const { data, error } = await admin
    .from("consumers")
    .select(args.select)
    .eq("id", args.id)
    .single();
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: data as unknown as Record<string, unknown> };
}

// ── insertFirstConsumerRow — a guest's first row (MESITA-7889) ─────────────

/**
 * The lazy first insert of consumer-profile-get and consumer-profile-update:
 * a member code from consumer_code_generate and the Auth phone. A code clash
 * draws a new code, three attempts in all. A clash on the user id is not a
 * code clash: a parallel request already made this guest's row, so it answers
 * `conflict` at once, as three code clashes do. `select`, when given, re-reads
 * the row. Each caller decides what a conflict means.
 */
export async function insertFirstConsumerRow(
  admin: SupabaseClient,
  userId: string,
  phone: string | null,
  select?: string,
): Promise<
  | { ok: true; row: Record<string, unknown> | null }
  | { ok: false; conflict: true }
  | { ok: false; conflict: false; error: string }
> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const codeResult = await admin.rpc("consumer_code_generate");
    if (codeResult.error) return { ok: false, conflict: false, error: codeResult.error.message };
    const inserted = await writeConsumer(admin, {
      mode: "insert",
      id: userId,
      patch: { code: codeResult.data as string, phone },
      select,
    });
    if (inserted.ok) return { ok: true, row: inserted.row };
    if (inserted.code !== "23505") return { ok: false, conflict: false, error: inserted.error };
    if (inserted.error.includes("consumers_pkey")) break;
  }
  return { ok: false, conflict: true };
}

// ── The two writes outside the patch door (MESITA-5454) ────────────────────
// Plan and pay method are not ConsumerDoc fields: Stripe decides the plan and
// the Pay tab the method. Each is one plain UPDATE of the guest's own row
// (they were the SQL functions consumer_plan_sync and consumer_set_pay_method).

export const PAY_METHODS = ["card", "apple_pay", "google_pay"] as const;
export type PayMethod = typeof PAY_METHODS[number];

/** The Pay tab's one saved way. false when no such guest. */
export async function writeConsumerPayMethod(
  admin: SupabaseClient,
  consumerId: string,
  method: PayMethod,
): Promise<{ ok: true; found: boolean } | { ok: false; error: string }> {
  const { data, error } = await admin.from("consumers")
    .update({ pay_method: method })
    .eq("id", consumerId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  return { ok: true, found: (data ?? []).length > 0 };
}

/** The plan columns of `consumers`: what the plan's readers select and what
 *  writeConsumerPlan returns. The one list (guest-plan.ts re-exports it). */
export const PLAN_COLUMNS =
  "plan, reservation_cap_override, plan_stripe_subscription, plan_livemode, plan_paid_until, plan_cancel_at_period_end";

export type ConsumerPlanPatch = {
  plan: string;
  plan_stripe_subscription: string | null;
  plan_livemode: boolean | null;
  plan_paid_until: string | null;
  plan_cancel_at_period_end: boolean;
};

/** What Stripe says about the guest's Pro, on a live (not deleted) account.
 *  Returns the fresh plan columns, or null when no such guest. */
export async function writeConsumerPlan(
  admin: SupabaseClient,
  consumerId: string,
  patch: ConsumerPlanPatch,
): Promise<{ ok: true; row: Record<string, unknown> | null } | { ok: false; error: string }> {
  const { data, error } = await admin.from("consumers")
    .update(patch)
    .eq("id", consumerId)
    .is("deleted_at", null)
    .select(PLAN_COLUMNS);
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  return { ok: true, row: rows[0] ?? null };
}

// ── readGuestLocale — the language a push is written in (MESITA-5826) ──────

/** The guest's saved language (consumers.locale): one of GUEST_LOCALES, or
 *  null when they never chose or the row is missing. A failed read is
 *  reported, never read as "no choice". */
export async function readGuestLocale(
  admin: SupabaseClient,
  consumerId: string,
): Promise<{ ok: true; locale: GuestLocale | null } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("consumers")
    .select("locale")
    .eq("id", consumerId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const locale = (data as { locale?: unknown } | null)?.locale;
  return { ok: true, locale: guestLocaleOf(locale) };
}

/** Several guests' saved languages in one read (MESITA-6545: a place's team
 *  pushed together), by consumer id; a guest who never chose is absent. */
export async function readGuestLocales(
  admin: SupabaseClient,
  consumerIds: string[],
): Promise<{ ok: true; locales: Map<string, GuestLocale> } | { ok: false; error: string }> {
  const locales = new Map<string, GuestLocale>();
  if (consumerIds.length === 0) return { ok: true, locales };
  const { data, error } = await admin
    .from("consumers")
    .select("id, locale")
    .in("id", consumerIds);
  if (error) return { ok: false, error: error.message };
  for (const row of (data ?? []) as { id?: unknown; locale?: unknown }[]) {
    const locale = guestLocaleOf(row.locale);
    if (typeof row.id === "string" && locale) locales.set(row.id, locale);
  }
  return { ok: true, locales };
}

/** The member's random folder in consumer-avatars (MESITA-6174), or null when
 *  there is no row or it cannot be read: the caller then uses the auth user id
 *  folder, which is always accepted. */
export async function readAvatarKey(admin: SupabaseClient, consumerId: string): Promise<string | null> {
  try {
    const { data, error } = await admin.from("consumers").select("avatar_key").eq("id", consumerId).maybeSingle();
    if (error) return null;
    return (data?.avatar_key as string | null) ?? null;
  } catch {
    return null;
  }
}

// ── readSocialStanding — may this guest see Social (MESITA-4850) ──────────

/** What decides the viewer's own privacy level. */
export async function readSocialStanding(
  admin: SupabaseClient,
  consumerId: string,
): Promise<
  | {
    ok: true;
    row: SocialFacts | null;
  }
  | { ok: false; error: string }
> {
  const cols = "birth_year, social_private";
  const { data: raw, error } = await admin
    .from("consumers")
    .select(cols)
    .eq("id", consumerId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const data = raw as unknown as Record<string, unknown> | null;
  return {
    ok: true,
    row: data
      ? {
        birth_year: (data.birth_year as number | null) ?? null,
        social_private: (data.social_private as boolean | null) ?? null,
      }
      : null,
  };
}

/** The guest's own first and last name, "" where they gave none or the read
 *  failed (the Chat's card asks for it then, MESITA-7163). */
export async function readConsumerName(admin: SupabaseClient, consumerId: string): Promise<{ first: string; last: string }> {
  const { data, error } = await admin.from("consumers").select("first_name, last_name").eq("id", consumerId).maybeSingle();
  if (error) console.error("[consumer-doc] name:", error.message);
  const row = data as { first_name?: string | null; last_name?: string | null } | null;
  return { first: row?.first_name?.trim() ?? "", last: row?.last_name?.trim() ?? "" };
}
