// _shared/admin/config-section-capabilities.ts — the `capabilities` section
// (MESITA-7700): Admin › Capabilities, five switches that hide a whole
// product everywhere. The reader every door obeys is
// _shared/core/capabilities.ts; this is only the console's read and save.
//
// READ answers every capability's state (a stored boolean, else its
// default), so the page draws five switches and holds no default of its own.
//
// WRITE is a per-key merge that REFUSES rather than coerces: only the keys
// sent change, a key that is not a capability or a value that is not a
// boolean is a 400, and nothing is written. It carries the
// `expectedUpdatedAt` the page loaded: none is 409 `stampRequired()`, a stale
// one 409 `config_conflict` (MESITA-5979).
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { capabilitiesFrom, CAPABILITY_NAMES, type CapabilityStates } from "../core/capabilities.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import { appConfigMissing, type ConfigSection, type SectionWriteContext } from "./config-section-base.ts";

type CapabilityChanges =
  | { ok: true; changes: Partial<CapabilityStates> }
  | { ok: false; error: string };

/** The keys a save sent, checked. Pure. Refuses, never coerces. */
export function validateCapabilityChanges(sent: unknown): CapabilityChanges {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return { ok: false, error: "config must be an object of capabilities" };
  }
  const o = sent as Record<string, unknown>;
  const known: readonly string[] = CAPABILITY_NAMES;
  const changes: Partial<CapabilityStates> = {};
  for (const key of Object.keys(o)) {
    if (!known.includes(key)) {
      return { ok: false, error: `unknown capability "${key}": expected one of ${CAPABILITY_NAMES.join(", ")}` };
    }
    if (typeof o[key] !== "boolean") return { ok: false, error: `${key} must be true or false` };
    changes[key as keyof CapabilityStates] = o[key] as boolean;
  }
  return { ok: true, changes };
}

export async function writeCapabilitiesSection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const checked = validateCapabilityChanges(ctx.body.config);
  if (!checked.ok) return jsonError(checked.error, 400);

  const cur = await readAppConfig(ctx.admin, section.column, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();

  const next = { ...asRecord(cur.row[section.column]), ...checked.changes };
  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved.response;
  return jsonOk({
    config: capabilitiesFrom(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
  });
}
