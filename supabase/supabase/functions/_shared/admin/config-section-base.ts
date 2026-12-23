// _shared/admin/config-section-base.ts
//
// The contract every admin config section shares, plus the two default
// behaviours most of them are: read the section's jsonb column and hand back
// the normalized blob, or normalize the whole blob the console sent and write
// it back.
//
// The sections are registered in config-sections.ts (discovery, enricher,
// models, reservations, flags, money, edition). They are
// not the same function eight times: most writes carry real per-section
// validation (the enricher's ranged knobs and image-funnel lock, models'
// structural rebuild, the per-key merges and the stale-save 409). So a section
// DECLARES its column and its normalizer here and MAY override read, write, or
// both with its own module. Nothing is flattened into an if/else and nothing
// is dropped because "the generic path covers it".
//
// Lives apart from config-sections.ts (the registry) only to keep the imports
// acyclic: the section modules import this, the registry imports them.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";

/** What a per-section write handler is handed. */
export type SectionWriteContext = {
  admin: SupabaseClient;
  /** auth.users id of the super-admin saving — lands in app_config.updated_by. */
  userId: string;
  /** The whole parsed request body, `section` included. */
  body: Record<string, unknown>;
};

export type ConfigSection = {
  /** The app_config jsonb column this section owns. */
  column: string;
  /** Raw jsonb -> the shape the console renders. */
  normalize: (raw: unknown) => unknown;
  /** Prefix on a failed read. Defaults to `<column>_read`. */
  readError?: string;
  /** Whole-section read. Defaults to `readSectionColumn` below. */
  read?: (
    admin: SupabaseClient,
    section: ConfigSection,
  ) => Promise<Response>;
  /** Whole-section write. Defaults to `writeSectionColumn` below. */
  write?: (
    ctx: SectionWriteContext,
    section: ConfigSection,
  ) => Promise<Response>;
};

/** The 500 every section returns when the singleton row itself is gone. */
export function appConfigMissing(): Response {
  return jsonError("app_config missing", 500);
}

/** The default read: `{ ok, config: normalize(column), updatedAt }`. */
export async function readSectionColumn(
  admin: SupabaseClient,
  section: ConfigSection,
): Promise<Response> {
  const res = await readAppConfig(
    admin,
    `${section.column}, updated_at`,
    section.readError ?? `${section.column}_read`,
  );
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  return jsonOk({
    config: section.normalize(res.row[section.column]),
    updatedAt: res.row.updated_at,
  });
}

/**
 * The default write: WHOLE-BLOB. Every one of these sections holds a related
 * set of knobs (a ceiling that can never sit below its floor, an ordered list,
 * exponents that only mean anything against each other), so the console sends
 * the complete policy and the normalizer rebuilds it — a per-key merge could
 * persist half a rebalance nobody designed.
 *
 * Like every section's, the write is conditional on the `expectedUpdatedAt`
 * the page loaded: none is 409 `stampRequired()`, a stale one 409
 * `config_conflict`, and nothing is written (MESITA-5979).
 */
export async function writeSectionColumn(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const next = section.normalize(ctx.body.config);
  const res = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!res.ok) return res.response;
  return jsonOk({
    config: section.normalize(res.row[section.column]),
    updatedAt: res.row.updated_at,
  });
}

/**
 * The per-key merge the capabilities, edition and money sections save with:
 * `validate` refuses the save or answers the keys to lay over, every other
 * stored key stays, and the write is conditional on `expectedUpdatedAt` as
 * above. The caller shapes its own answer from the saved row.
 */
export async function mergeSectionColumn(
  ctx: SectionWriteContext,
  section: ConfigSection,
  validate: (sent: unknown) => { ok: true; changes: Record<string, unknown> } | { ok: false; error: string },
): Promise<{ ok: true; stored: unknown; updatedAt: unknown } | { ok: false; response: Response }> {
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected;
  const checked = validate(ctx.body.config);
  if (!checked.ok) return { ok: false, response: jsonError(checked.error, 400) };

  const cur = await readAppConfig(ctx.admin, section.column, `${section.column}_read`);
  if (!cur.ok) return cur;
  if (!cur.row) return { ok: false, response: appConfigMissing() };

  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: { ...asRecord(cur.row[section.column]), ...checked.changes }, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved;
  return { ok: true, stored: saved.row[section.column], updatedAt: saved.row.updated_at };
}
