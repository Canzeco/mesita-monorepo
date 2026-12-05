// _shared/admin/config-section-flags.ts — the `flags` section (MESITA-5537).
//
// The feature flags on app_config.feature_flags, flipped from the admin
// console. The list of flags is code (FLAGS in _shared/core/flags.ts), so
// READ owns a handler: beside each flag's state it names what the flag shows
// and which server path reads it, and the console draws Enforced or Not wired
// from that instead of keeping its own copy of the list.
//
// WRITE owns one because a flag save is a per-key merge that REFUSES rather
// than coerces: the sent flags lay over the stored ones (a page that loaded
// before a flag existed cannot turn it off), a value that is not true or
// false is a 400 (never quietly "off"), and a name that is no longer a flag
// is dropped, sent or stored. The write is always conditional on
// `expectedUpdatedAt` (the `updatedAt` the page loaded): a page someone saved
// under answers 409 `config_conflict` and writes nothing (MESITA-5569), and so
// does a save that sends no stamp, which would otherwise be written over
// whatever another admin just saved (MESITA-5617). 409 `config_conflict` is
// the answer the console already shows as "Config changed, reload".
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, jsonError, jsonOk } from "../core/http.ts";
import { FLAG_NAMES, FLAGS, flagsFrom } from "../core/flags.ts";
import { readAppConfig, writeAppConfig } from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";

/** Each flag as the console lists it: its name, what it shows, its reader. */
function knownFlags() {
  return FLAG_NAMES.map((name) => ({ name, about: FLAGS[name].about, reader: FLAGS[name].reader }));
}

export async function readFlagsSection(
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
    config: flagsFrom(res.row[section.column]),
    known: knownFlags(),
    updatedAt: res.row.updated_at,
  });
}

export async function writeFlagsSection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = ctx.body.expectedUpdatedAt;
  if (expected !== undefined && expected !== null && typeof expected !== "string") {
    return jsonError("expectedUpdatedAt must be the updatedAt string the page loaded", 400);
  }
  if (!expected) {
    return json(
      { ok: false, code: "config_conflict", error: "expectedUpdatedAt is required: reload, then save" },
      409,
    );
  }
  const sent = ctx.body.config;
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return jsonError("config must be an object of flag: true | false", 400);
  }
  const changes = sent as Record<string, unknown>;
  for (const name of FLAG_NAMES) {
    if (Object.hasOwn(changes, name) && typeof changes[name] !== "boolean") {
      return jsonError(`${name} must be true or false`, 400);
    }
  }

  const current = await readAppConfig(ctx.admin, section.column, `${section.column}_read`);
  if (!current.ok) return current.response;
  if (!current.row) return appConfigMissing();

  const next = flagsFrom(current.row[section.column]);
  for (const name of FLAG_NAMES) {
    if (Object.hasOwn(changes, name)) next[name] = changes[name] === true;
  }

  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected },
  );
  if (!saved.ok) return saved.response;
  return jsonOk({
    config: flagsFrom(saved.row[section.column]),
    known: knownFlags(),
    updatedAt: saved.row.updated_at,
  });
}
