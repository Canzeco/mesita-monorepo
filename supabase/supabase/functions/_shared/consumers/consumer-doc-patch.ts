// The consumer patch: ConsumerDoc's stored shape, the closed key set a patch
// may name, and validateConsumerPatch (belt 2). Split out of consumer-doc.ts
// (MESITA-7046); the two-belt pattern and the invariants are documented in
// consumer-doc.ts's header. writeConsumer there is the only writer.

import { isNullableString } from "../core/doc-schema.ts";
import { followerReadError } from "./consumer-instagram.ts";

// ── ConsumerDoc — the full row shape ────────────────────────────────────────

type ConsumerDoc = {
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
  // MESITA-7191: the calling number of an account Mesita Line made
  // (line-account.ts, the one writer). null on every account a person made.
  line_phone: string | null;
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
  "line_phone",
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

type ConsumerValidationResult =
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

/** The two languages a guest can choose (MESITA-5707, Genesis L2): the
 *  catalogs' own codes. Spanish is `es-MX`, the catalog that exists; any
 *  `es-*` device maps to it. The DB CHECK (consumers_locale_known) still
 *  allows a third, pt-BR, which nothing writes since MESITA-7237. */
export const GUEST_LOCALES = ["en", "es-MX"] as const;
export type GuestLocale = typeof GUEST_LOCALES[number];

/** One of the two codes, exactly as written (no trimming, no case fold). */
function isGuestLocale(v: unknown): v is GuestLocale {
  return typeof v === "string" && (GUEST_LOCALES as readonly string[]).includes(v);
}

/** A sent or stored language as one of the two codes; null when it is
 *  neither. Portuguese is English (MESITA-7237): older phone builds still
 *  offer it and send pt-BR, so it is accepted, never refused. */
export function guestLocaleOf(v: unknown): GuestLocale | null {
  if (isGuestLocale(v)) return v;
  return v === "pt-BR" || v === "pt" ? "en" : null;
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
      "line_phone",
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
    const locale = guestLocaleOf(raw.locale);
    if (raw.locale !== null && locale === null) {
      return { ok: false, error: `locale must be ${GUEST_LOCALES.join(", ")} or null` };
    }
    patch.locale = locale;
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
