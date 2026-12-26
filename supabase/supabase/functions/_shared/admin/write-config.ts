// _shared/admin/write-config.ts
//
// THE app_config door. Every read and every write of the settings singleton
// that the admin console drives goes through these two functions, so the
// config surface has one `.from("app_config")` read chain and one write chain,
// and the write-surface ratchet has one name to allow.
//
// writeAppConfig is called by the sections of admin-config-update, which
// dispatches through _shared/admin/config-sections.ts. readAppConfig is called
// by those sections, by admin-config-get's Crenup payload
// (_shared/admin/config-crenup.ts), and by the readers outside the console
// that want one column of the row: wallet/money-config.ts, wallet/special.ts,
// places/create-place-gates.ts, admin/retry-settle.ts, admin-families-get and
// cron-wallet-settle. The runtime readers of one domain's config
// (discovery-config.ts, reservations-config.ts, core/flags.ts and their like)
// keep their own read, with their own defaults and cache; none of them writes.
//
// Both helpers take the column list verbatim so a caller can select or patch
// whatever it owns — the enricher touches two columns, a section's read adds
// updated_at, a money reader wants one column and no stamp. Neither adds
// `updated_by`: the caller owns the patch.
//
// The one writer of public.app_config (MESITA-5448): besides the door, the
// raw agents_config write internal-reservationist-sync runs lives
// here too (writeAgentsConfig, below).
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, jsonError } from "../core/http.ts";

/** One app_config row, keyed by whichever columns the caller selected. */
type AppConfigRow = Record<string, unknown>;

type ConfigRowResult =
  | { ok: true; row: AppConfigRow | null }
  | { ok: false; response: Response };

/**
 * Read the singleton. `row` is null only when the row itself is missing, which
 * the migrations make impossible — each caller decides whether that is a 500
 * or a default, exactly as it did before the collapse.
 */
export async function readAppConfig(
  admin: SupabaseClient,
  columns: string,
  errorPrefix: string,
): Promise<ConfigRowResult> {
  const { data, error } = await admin
    .from("app_config")
    .select(columns)
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    return {
      ok: false,
      response: jsonError(`${errorPrefix}: ${error.message}`, 500),
    };
  }
  return { ok: true, row: (data ?? null) as AppConfigRow | null };
}

/** 409 `config_conflict`: the answer the console shows as "Config changed,
 *  reload". Nothing was written. */
export function configConflict(error = "config changed, reload"): Response {
  return json({ ok: false, code: "config_conflict", error }, 409);
}

const STAMP_SHAPE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2})(?::?(\d{2}))?)$/;

/**
 * True for an ISO 8601 timestamp with its zone, the shape `updated_at` leaves
 * the server in ("2026-12-04T10:00:00.123456+00:00", or with Z), naming a real
 * date and time. Anything else is text Postgres cannot compare with a
 * timestamptz: sent to `.eq("updated_at", …)` it would be a 500 (MESITA-5631).
 */
export function isIsoTimestamp(v: string): boolean {
  const m = STAMP_SHAPE.exec(v);
  if (!m) return false;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number);
  if (y < 1 || h > 23 || mi > 59 || s > 59) return false;
  if (Number(m[7] ?? 0) > 15 || Number(m[8] ?? 0) > 59) return false;
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
}

type ExpectedStamp =
  | { ok: true; stamp: string | null }
  | { ok: false; response: Response };

/**
 * THE check of a save's `expectedUpdatedAt` (the `updatedAt` the page
 * loaded), run by every section that takes one, before it reads or writes:
 *
 *   absent, null or ""    `stamp: null`, which every section refuses with
 *                         `stampRequired()` (requireExpectedUpdatedAt does
 *                         both steps, MESITA-5979).
 *   not a string          400.
 *   not an ISO timestamp  400 (whitespace, "abc", a date that does not exist).
 *   an ISO timestamp      `stamp`, verbatim, for writeAppConfig's condition.
 */
export function readExpectedUpdatedAt(raw: unknown): ExpectedStamp {
  if (raw === undefined || raw === null || raw === "") return { ok: true, stamp: null };
  if (typeof raw !== "string") {
    return {
      ok: false,
      response: jsonError("expectedUpdatedAt must be the updatedAt string the page loaded", 400),
    };
  }
  if (!isIsoTimestamp(raw)) {
    return {
      ok: false,
      response: jsonError("expectedUpdatedAt must be an ISO timestamp: the updatedAt the page loaded", 400),
    };
  }
  return { ok: true, stamp: raw };
}

/** The refusal of a save that sent no stamp: written blind it would land over
 *  whatever another admin just saved. Every section refuses one (MESITA-5979). */
export function stampRequired(): Response {
  return configConflict("expectedUpdatedAt is required: reload, then save");
}

type RequiredStamp =
  | { ok: true; stamp: string }
  | { ok: false; response: Response };

/**
 * `readExpectedUpdatedAt`, then the refusal of a missing stamp: 400 for a
 * stamp that is not a timestamp, 409 `stampRequired()` for none, else the
 * stamp for writeAppConfig. Run before anything is read or written.
 */
export function requireExpectedUpdatedAt(raw: unknown): RequiredStamp {
  const expected = readExpectedUpdatedAt(raw);
  if (!expected.ok) return expected;
  if (expected.stamp === null) return { ok: false, response: stampRequired() };
  return { ok: true, stamp: expected.stamp };
}

/**
 * Patch the singleton and hand back the columns named in `columns`, only if
 * the row is still the one the page loaded (MESITA-4454, H-3; MESITA-5979):
 * `update … where id = 1 and updated_at = $expected`. Zero rows means someone
 * saved since the page read, and the answer is 409 `config_conflict`; the
 * row's `app_config_set_updated_at` trigger stamps every write. There is no
 * unconditional write: a section that has no stamp refuses before it gets
 * here (`requireExpectedUpdatedAt`). A stamp that is not a timestamp never
 * reaches Postgres: 400, nothing written (this is the door's own bolt).
 */
export async function writeAppConfig(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  columns: string,
  errorPrefix: string,
  opts: { expectedUpdatedAt: string },
): Promise<{ ok: true; row: AppConfigRow } | { ok: false; response: Response }> {
  if (typeof opts?.expectedUpdatedAt !== "string" || !isIsoTimestamp(opts.expectedUpdatedAt)) {
    return {
      ok: false,
      response: jsonError(`${errorPrefix}: expectedUpdatedAt is not an ISO timestamp`, 400),
    };
  }
  const { data, error } = await admin
    .from("app_config")
    .update(patch)
    .eq("id", 1)
    .eq("updated_at", opts.expectedUpdatedAt)
    .select(columns)
    .maybeSingle();
  if (error) {
    return {
      ok: false,
      response: jsonError(`${errorPrefix}: ${error.message}`, 500),
    };
  }
  if (!data) return { ok: false, response: configConflict() };
  return { ok: true, row: data as unknown as AppConfigRow };
}

/**
 * The Reservationist sync's raw write of agents_config (ids + prompt hash).
 * No `.select()` and no conditional guard (MESITA-5448).
 */
export async function writeAgentsConfig(
  admin: SupabaseClient,
  next: unknown,
) {
  return await admin
    .from("app_config")
    .update({ agents_config: next })
    .eq("id", 1);
}
