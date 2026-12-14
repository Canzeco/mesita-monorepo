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
//   - instagram_handle, if set, matches ^[a-z0-9._]{1,30}$ — the exact DB
//     CHECK (20260705090000).
//   - instagram_followers_count, if set, is a non-negative integer — the
//     exact DB CHECK (0034_consumer_membership, "consumer_instagram_
//     followers_count >= 0").
//   - instagram_followers_count and instagram_synced_at (when the count was
//     read) are written together, both set or both null — the DB CHECK
//     consumer_instagram_follower_stamp_check (MESITA-5589). Null = unknown.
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
import { isNullableString } from "../core/doc-schema.ts";
import { AVATAR_BUCKET, avatarObjectPath, isInstagramCopy, PHOTO_ASK_GAP_MS } from "../social/instagram-photo.ts";
import { PHOTO_WIDTHS, sizePath } from "../places/photo-sizes.ts";
import { consumerSelect, foldInstagram, followerRead, followerReadError, splitPatch } from "./consumer-instagram.ts";

// ── ConsumerDoc — the full row shape ────────────────────────────────────────

export type ConsumerDoc = {
  id: string;
  code: string | null;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  sex: "male" | "female" | "other" | null;
  birthday: string | null;
  // MESITA-4302: the year the guest gave; the age floor reads it.
  birth_year: number | null;
  phone: string | null;
  avatar_url: string | null;
  instagram_handle: string | null;
  // MESITA-5589: optional. Null = unknown; a changed handle clears it (DB
  // trigger consumer_instagram_follower_stamp).
  instagram_followers_count: number | null;
  // When that count was read; set exactly when the count is (followerRead).
  instagram_synced_at: string | null;
  // When the handle was saved (consumer_instagram_set_handle). The DB CHECK
  // refuses a handle without it.
  instagram_verified_at: string | null;
  // MESITA-5233: the guest's yes to copy the Instagram picture at the DM
  // check. Default false; reset when the handle changes.
  use_instagram_photo: boolean;
  // MESITA-5342: when that yes was last said; another within 60 minutes is
  // refused (instagram-photo.ts photoAskWaitMinutes).
  instagram_photo_asked_at: string | null;
  // No appear_anonymous: "Public profile" was removed (Pato, MESITA-4690: "all
  // profiles are public in Mesita"). The column stays, forced false by
  // consumers_profile_always_public, until the follow-up drops it; a patch
  // naming it is refused (REMOVED_FIELD_APPEAR_ANONYMOUS).
  // MESITA-4659: may Mesita show the handle to others? null = no choice made =
  // hidden; only true shows it (place_shown_handle). A new handle, Disconnect
  // and account deletion put it back to null.
  instagram_handle_shown: boolean | null;
  // MESITA-4850: the guest chose Private (social-level.ts reads it).
  social_private: boolean;
  // MESITA-4662: the follower emulator (test mode only). null = the real count
  // counts; a number stands in for it. 0..100,000,000.
  instagram_followers_emulated: number | null;
  // MESITA-5707: the language the guest chose. null = no choice: follow the
  // device. Server-written text (a push, a notification row) reads it.
  locale: GuestLocale | null;
  // Not here on purpose: plan, which this door cannot touch and rejects as
  // an unknown field. VIP is deleted (MESITA-5455): no door reads or writes
  // its columns.
  created_at: string;
  deleted_at: string | null;
};

// Every field a patch may touch — everything except `id` (identity, set only
// via the insert path below), `created_at` (server-stamped, never patched) and
// `full_name` (the database derives it from first_name + last_name,
// MESITA-6169). `as const satisfies` makes a typo here a compile error.
export const CONSUMER_PATCH_KEYS = [
  "code",
  "first_name",
  "last_name",
  "sex",
  "birthday",
  "birth_year",
  "phone",
  "avatar_url",
  "instagram_handle",
  "instagram_followers_count",
  "instagram_synced_at",
  "instagram_verified_at",
  "use_instagram_photo",
  "instagram_photo_asked_at",
  "instagram_handle_shown",
  "social_private",
  "instagram_followers_emulated",
  "locale",
  "deleted_at",
] as const satisfies readonly (keyof Omit<ConsumerDoc, "id" | "created_at" | "full_name">)[];

// Compile-time exhaustiveness check the other direction: if a field is ever
// added to ConsumerDoc and this array is forgotten, `_exhaustive` fails to
// type as `true` and the file stops compiling — the same discipline
// FUNCTION_STATE_KEYS borrows from CRENUP_STEP_META (MESITA-1222).
type _MissingFromPatchKeys = Exclude<
  keyof Omit<ConsumerDoc, "id" | "created_at" | "full_name">,
  typeof CONSUMER_PATCH_KEYS[number]
>;
const _assertNoMissingPatchKeys: _MissingFromPatchKeys extends never ? true
  : [
    "CONSUMER_PATCH_KEYS is missing a field from ConsumerDoc",
    _MissingFromPatchKeys,
  ] = true;
void _assertNoMissingPatchKeys;

export type ConsumerPatch = Partial<
  Pick<ConsumerDoc, typeof CONSUMER_PATCH_KEYS[number]>
>;

/** A string Date can read, or null: the check every timestamp field shares. */
function isTimestampOrNull(v: unknown): v is string | null {
  return v === null || (typeof v === "string" && !Number.isNaN(Date.parse(v)));
}

// ── validateConsumerPatch — belt 2 ─────────────────────────────────────────

export type ConsumerValidationResult =
  | { ok: true; patch: ConsumerPatch }
  | { ok: false; error: string; code?: string };

/** MESITA-4690: the one answer for a write naming the retired Public profile
 *  field, from the consumer EF and from any writeConsumer caller (an MCP
 *  agent included). Names the field, says to drop it, and carries a stable
 *  code. */
export const REMOVED_FIELD_APPEAR_ANONYMOUS = {
  error:
    "appear_anonymous: Public profile was removed; every profile is public. Remove appear_anonymous from the request.",
  code: "field_removed",
} as const;

const SEX_VALUES = new Set(["male", "female", "other"]);

/** The three languages a guest can choose (MESITA-5707, Genesis L2): the
 *  catalogs' own codes, and the DB CHECK's (consumers_locale_known). Spanish
 *  is `es-MX`, the catalog that exists; any `es-*` device maps to it. */
export const GUEST_LOCALES = ["en", "es-MX", "pt-BR"] as const;
export type GuestLocale = typeof GUEST_LOCALES[number];

/** One of the three codes, exactly as written (no trimming, no case fold). */
export function isGuestLocale(v: unknown): v is GuestLocale {
  return typeof v === "string" && (GUEST_LOCALES as readonly string[]).includes(v);
}

// Consumer QR codes: sequential 8 digits, canonical form 0000-0000 … 9999-9999.
const CODE_RE = /^[0-9]{4}-[0-9]{4}$/;

export function isCanonicalConsumerCode(code: string): boolean {
  return CODE_RE.test(code);
}

const INSTAGRAM_HANDLE_RE = /^[a-z0-9._]{1,30}$/;

/** The follower emulator's ceiling (MESITA-4662), the DB CHECK's. */
export const EMULATED_FOLLOWERS_MAX = 100_000_000;

/** An emulated follower count: an integer 0..EMULATED_FOLLOWERS_MAX. */
export function isEmulatedFollowers(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= EMULATED_FOLLOWERS_MAX;
}

/**
 * The consumer aggregate's runtime shape guard. Rejects an unknown key
 * (closed key set), a wrong-typed value, or a value that breaks one of the
 * invariants documented above. Returns the same patch back,
 * narrowed to ConsumerPatch, so a caller that passed validation never
 * re-checks what this function already confirmed.
 */
export function validateConsumerPatch(
  input: unknown,
): ConsumerValidationResult {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, error: "consumer patch must be an object" };
  }
  const raw = input as Record<string, unknown>;

  // Before the unknown-key loop, so the caller learns the field was removed
  // rather than "unknown consumer field" (MESITA-4690).
  if ("appear_anonymous" in raw) {
    return { ok: false, ...REMOVED_FIELD_APPEAR_ANONYMOUS };
  }

  for (const key of Object.keys(raw)) {
    if (!(CONSUMER_PATCH_KEYS as readonly string[]).includes(key)) {
      return { ok: false, error: `unknown consumer field: ${key}` };
    }
  }

  const patch: ConsumerPatch = {};

  if ("code" in raw) {
    const v = raw.code;
    if (v !== null && (typeof v !== "string" || !CODE_RE.test(v))) {
      return { ok: false, error: "code must be 0000-0000 format" };
    }
    patch.code = v as string | null;
  }
  for (
    const key of [
      "first_name",
      "last_name",
      "phone",
      "avatar_url",
    ] as const
  ) {
    if (!(key in raw)) continue;
    const v = raw[key];
    if (!isNullableString(v)) {
      return { ok: false, error: `${key} must be a string or null` };
    }
    patch[key] = v;
  }
  if ("sex" in raw) {
    const v = raw.sex;
    if (v !== null && (typeof v !== "string" || !SEX_VALUES.has(v))) {
      return { ok: false, error: "sex must be 'male', 'female', 'other', or null" };
    }
    patch.sex = v as "male" | "female" | "other" | null;
  }
  if ("birthday" in raw) {
    const v = raw.birthday;
    if (
      v !== null && (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v))
    ) {
      return { ok: false, error: "birthday must be YYYY-MM-DD or null" };
    }
    patch.birthday = v as string | null;
  }
  if ("birth_year" in raw) {
    const v = raw.birth_year;
    if (
      v !== null &&
      (typeof v !== "number" || !Number.isInteger(v) || v < 1900 || v > 2100)
    ) {
      return { ok: false, error: "birth_year must be an integer 1900-2100 or null" };
    }
    patch.birth_year = v as number | null;
  }
  if ("instagram_handle" in raw) {
    const v = raw.instagram_handle;
    if (v !== null && (typeof v !== "string" || !INSTAGRAM_HANDLE_RE.test(v))) {
      return {
        ok: false,
        error: "instagram_handle must match ^[a-z0-9._]{1,30}$ or be null",
      };
    }
    patch.instagram_handle = v as string | null;
  }
  if ("instagram_followers_count" in raw) {
    const v = raw.instagram_followers_count;
    if (
      v !== null && (typeof v !== "number" || !Number.isInteger(v) || v < 0)
    ) {
      return {
        ok: false,
        error:
          "instagram_followers_count must be a non-negative integer or null",
      };
    }
    patch.instagram_followers_count = v as number | null;
  }
  if ("instagram_synced_at" in raw) {
    const v = raw.instagram_synced_at;
    if (!isTimestampOrNull(v)) {
      return { ok: false, error: "instagram_synced_at must be an ISO timestamp string or null" };
    }
    patch.instagram_synced_at = v as string | null;
  }
  const pairError = followerReadError(raw);
  if (pairError) return { ok: false, error: pairError };
  if ("instagram_verified_at" in raw) {
    const v = raw.instagram_verified_at;
    if (!isTimestampOrNull(v)) {
      return {
        ok: false,
        error: "instagram_verified_at must be an ISO timestamp string or null",
      };
    }
    patch.instagram_verified_at = v;
  }
  if ("use_instagram_photo" in raw) {
    const v = raw.use_instagram_photo;
    if (typeof v !== "boolean") {
      return { ok: false, error: "use_instagram_photo must be a boolean" };
    }
    patch.use_instagram_photo = v;
  }
  if ("instagram_photo_asked_at" in raw) {
    const v = raw.instagram_photo_asked_at;
    if (!isTimestampOrNull(v)) {
      return { ok: false, error: "instagram_photo_asked_at must be an ISO timestamp string or null" };
    }
    patch.instagram_photo_asked_at = v;
  }
  if ("instagram_handle_shown" in raw) {
    const v = raw.instagram_handle_shown;
    if (v !== null && typeof v !== "boolean") {
      return { ok: false, error: "instagram_handle_shown must be a boolean or null" };
    }
    patch.instagram_handle_shown = v;
  }
  if ("social_private" in raw) {
    const v = raw.social_private;
    if (typeof v !== "boolean") {
      return { ok: false, error: "social_private must be a boolean" };
    }
    patch.social_private = v;
  }
  if ("instagram_followers_emulated" in raw) {
    const v = raw.instagram_followers_emulated;
    if (v !== null && !isEmulatedFollowers(v)) {
      return {
        ok: false,
        error: `instagram_followers_emulated must be an integer 0-${EMULATED_FOLLOWERS_MAX} or null`,
      };
    }
    patch.instagram_followers_emulated = v as number | null;
  }
  if ("locale" in raw) {
    const v = raw.locale;
    if (v !== null && !isGuestLocale(v)) {
      return { ok: false, error: `locale must be ${GUEST_LOCALES.join(", ")} or null` };
    }
    patch.locale = v;
  }
  if ("deleted_at" in raw) {
    const v = raw.deleted_at;
    if (!isTimestampOrNull(v)) {
      return {
        ok: false,
        error: "deleted_at must be an ISO timestamp string or null",
      };
    }
    patch.deleted_at = v;
  }

  return { ok: true, patch };
}

// ── writeConsumer — THE write door ─────────────────────────────────────────

export type ConsumerWriteResult =
  | { ok: true; row: Record<string, unknown> | null; count?: number }
  | { ok: false; error: string; code?: string };

export type ConsumerWriteArgs =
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
  let match: Record<string, unknown> = {};
  if (args.mode === "update" && args.match) {
    const { consumer: matchConsumer, instagram: matchInstagram } = splitPatch(args.match);
    match = matchConsumer;
    // The Instagram half of a match is read first: a row that no longer
    // holds those values is not written (count 0).
    if (Object.keys(matchInstagram).length > 0) {
      const { data, error } = await admin.from("consumer_instagram")
        .select(Object.keys(matchInstagram).join(", "))
        .eq("consumer_id", args.id)
        .maybeSingle();
      if (error) return { ok: false, error: error.message, code: error.code };
      const now = foldInstagram({ consumer_instagram: data } as Record<string, unknown>, Object.keys(matchInstagram).join(","));
      if (Object.entries(matchInstagram).some(([k, v]) => now[k] !== v)) return { ok: true, row: null, count: 0 };
    }
  }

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
    .select(consumerSelect(args.select))
    .eq("id", args.id)
    .single();
  if (error) return { ok: false, error: error.message, code: error.code };
  return { ok: true, row: foldInstagram(data as unknown as Record<string, unknown>, args.select) };
}

// ── The Instagram photo cooldown stamp (MESITA-6597) ───────────────────────
// "Once an hour at most" (MESITA-5342) is one conditional UPDATE, not a read
// then a write: Postgres re-checks the WHERE after a parallel request's
// update commits, so of N requests in the same second exactly one matches and
// starts the paid Apify read. writeConsumer's `match` cannot do this for an
// Instagram column (it reads that half first, outside the write).

/** Stamp instagram_photo_asked_at = `at` only if the last stamp is null or an
 *  hour old. `claimed` false = another request holds the hour (or no
 *  Instagram row). */
export async function claimInstagramPhotoAsk(
  admin: SupabaseClient,
  consumerId: string,
  at: Date = new Date(),
  gapMs: number = PHOTO_ASK_GAP_MS,
): Promise<{ ok: true; claimed: boolean } | { ok: false; error: string }> {
  const cutoff = new Date(at.getTime() - gapMs).toISOString();
  const { data, error } = await admin
    .from("consumer_instagram")
    .update({ instagram_photo_asked_at: at.toISOString() })
    .eq("consumer_id", consumerId)
    .or(`instagram_photo_asked_at.is.null,instagram_photo_asked_at.lte.${cutoff}`)
    .select("consumer_id");
  if (error) return { ok: false, error: error.message };
  return { ok: true, claimed: (data ?? []).length > 0 };
}

/** Give a claimed hour back when the save it belonged to failed: the stamp
 *  goes back to `previous`, only while it is still this request's `at`. */
export async function releaseInstagramPhotoAsk(
  admin: SupabaseClient,
  consumerId: string,
  at: Date,
  previous: string | null,
): Promise<void> {
  const { error } = await admin
    .from("consumer_instagram")
    .update({ instagram_photo_asked_at: previous })
    .eq("consumer_id", consumerId)
    .eq("instagram_photo_asked_at", at.toISOString());
  if (error) console.error("ig_photo_release_failed", JSON.stringify({ consumer_id: consumerId }));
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

export const PLAN_COLUMNS_WRITTEN =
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
    .select(PLAN_COLUMNS_WRITTEN);
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  return { ok: true, row: rows[0] ?? null };
}

// ── readInstagramStatus — what Me › Instagram polls (MESITA-2575) ──────────

/** The guest's handle and when a DM proved it. */
export async function readInstagramStatus(
  admin: SupabaseClient,
  consumerId: string,
): Promise<
  | { ok: true; handle: string | null; provedAt: string | null }
  | { ok: false; error: string }
> {
  const { data, error } = await admin
    .from("consumer_instagram")
    .select("instagram_handle, instagram_proved_at")
    .eq("consumer_id", consumerId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    handle: (data?.instagram_handle as string | null) ?? null,
    provedAt: (data?.instagram_proved_at as string | null) ?? null,
  };
}

// ── readInstagramPhotoFacts — the DM check's photo inputs (MESITA-5233) ────

/** The photo yes, the current picture and the birth year the webhook needs
 *  to decide a copy. A failed read is reported, never read as "no". */
export async function readInstagramPhotoFacts(
  admin: SupabaseClient,
  consumerId: string,
): Promise<
  | { ok: true; usePhoto: boolean; avatarUrl: string | null; avatarKey: string | null; birthYear: number | null }
  | { ok: false; error: string }
> {
  const cols = "use_instagram_photo, avatar_url, avatar_key, birth_year";
  const { data: raw, error } = await admin
    .from("consumers")
    .select(consumerSelect(cols))
    .eq("id", consumerId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const data = foldInstagram(raw as Record<string, unknown> | null, cols);
  return {
    ok: true,
    usePhoto: data?.use_instagram_photo === true,
    avatarUrl: (data?.avatar_url as string | null) ?? null,
    avatarKey: (data?.avatar_key as string | null) ?? null,
    birthYear: (data?.birth_year as number | null) ?? null,
  };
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
  return { ok: true, locale: isGuestLocale(locale) ? locale : null };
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
    if (typeof row.id === "string" && isGuestLocale(row.locale)) locales.set(row.id, row.locale);
  }
  return { ok: true, locales };
}

// ── disconnectInstagram — Me › Instagram's Disconnect (MESITA-3052) ────────

/** Takes the Instagram off the account: handle, follower count, verified
 *  time, the photo yes (MESITA-5233: a yes belongs to one account), and the
 *  picture when it is an Instagram copy (`{id}/instagram-…`; an upload stays).
 *  With `supabaseUrl`, the copy's stored files are deleted too, best-effort.
 *  The proof and a pending code go with the handle (DB trigger). */
export async function disconnectInstagram(
  admin: SupabaseClient,
  consumerId: string,
  supabaseUrl?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await admin
    .from("consumers")
    .select("avatar_url, avatar_key")
    .eq("id", consumerId)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const avatar = (data?.avatar_url as string | null) ?? null;
  const fromInstagram = supabaseUrl
    ? isInstagramCopy(avatar, consumerId, supabaseUrl, (data?.avatar_key as string | null) ?? null)
    : !!avatar && avatar.toLowerCase().includes(`${consumerId}/instagram-`);
  const written = await writeConsumer(admin, {
    mode: "update",
    id: consumerId,
    patch: {
      instagram_handle: null,
      ...followerRead(null),
      instagram_verified_at: null,
      // MESITA-4659: a choice was about that handle; the next one starts hidden.
      instagram_handle_shown: null,
      use_instagram_photo: false,
      ...(fromInstagram ? { avatar_url: null } : {}),
    },
  });
  if (!written.ok) return { ok: false, error: written.error };
  const path = fromInstagram && avatar && supabaseUrl ? avatarObjectPath(avatar, supabaseUrl) : null;
  if (path) {
    const { error: rmErr } = await admin.storage
      .from(AVATAR_BUCKET)
      .remove([path, ...PHOTO_WIDTHS.map((w) => sizePath(path, w))]);
    if (rmErr) console.error("ig_photo_remove_failed", JSON.stringify({ consumer_id: consumerId, orphan_path: path }));
  }
  return { ok: true };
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

// ── readSocialStanding — what Social masks by (MESITA-2594) ───────────────

/** What decides the viewer's own privacy level (MESITA-4850): you see others'
 *  handles only at the instagram level, showing yours. */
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
  const cols = "birth_year, social_private, instagram_verified_at, instagram_handle_shown";
  const { data: raw, error } = await admin
    .from("consumers")
    .select(consumerSelect(cols))
    .eq("id", consumerId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const data = foldInstagram(raw as Record<string, unknown> | null, cols);
  return {
    ok: true,
    row: data
      ? {
        birth_year: (data.birth_year as number | null) ?? null,
        social_private: (data.social_private as boolean | null) ?? null,
        instagram_verified_at: (data.instagram_verified_at as string | null) ??
          null,
        instagram_handle_shown: (data.instagram_handle_shown as boolean | null) ?? null,
      }
      : null,
  };
}
