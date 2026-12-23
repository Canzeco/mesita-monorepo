// _shared/admin/config-section-capabilities.ts — the `capabilities` section
// (MESITA-7700): Admin › Capabilities, five switches that hide a whole
// product everywhere. The reader every door obeys is
// _shared/core/capabilities.ts; this is only the console's read and save.
//
// READ answers every capability's state (a stored boolean, else its
// default), so the page draws five switches and holds no default of its own,
// and `rewards_test_places`, the places where Rewards works while its switch
// is off (MESITA-7731). Only this admin answer carries the list.
//
// WRITE is a per-key merge that REFUSES rather than coerces: only the keys
// sent change, a key that is not a capability or a value that is not a
// boolean is a 400, and nothing is written. The list is saved whole when it is
// sent and kept when it is not, so an older tab saving a switch keeps it. It carries the
// `expectedUpdatedAt` the page loaded: none is 409 `stampRequired()`, a stale
// one 409 `config_conflict` (MESITA-5979).
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import {
  capabilitiesFrom,
  CAPABILITY_NAMES,
  type CapabilityStates,
  REWARDS_TEST_PLACES,
  REWARDS_TEST_PLACES_MAX,
  rewardsTestPlacesFrom,
} from "../core/capabilities.ts";
import { isUuid } from "../places/place-id.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import { appConfigMissing, type ConfigSection, type SectionWriteContext } from "./config-section-base.ts";

type SectionAnswer = CapabilityStates & { [REWARDS_TEST_PLACES]: string[] };

/** The section as the console reads it. */
export function capabilitiesSectionFrom(raw: unknown): SectionAnswer {
  return { ...capabilitiesFrom(raw), [REWARDS_TEST_PLACES]: rewardsTestPlacesFrom(raw) };
}

type CapabilityChanges =
  | { ok: true; changes: Partial<SectionAnswer> }
  | { ok: false; error: string };

/** The keys a save sent, checked. Pure. Refuses, never coerces. */
export function validateCapabilityChanges(sent: unknown): CapabilityChanges {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return { ok: false, error: "config must be an object of capabilities" };
  }
  const o = sent as Record<string, unknown>;
  const known: readonly string[] = CAPABILITY_NAMES;
  const changes: Partial<SectionAnswer> = {};
  for (const key of Object.keys(o)) {
    if (key === REWARDS_TEST_PLACES) {
      const list = o[key];
      if (!Array.isArray(list) || !list.every(isUuid)) return { ok: false, error: `${key} must be a list of place ids` };
      const ids = [...new Set(list.map((id) => id.toLowerCase()))];
      if (ids.length > REWARDS_TEST_PLACES_MAX) return { ok: false, error: `${key} holds ${REWARDS_TEST_PLACES_MAX} places at most` };
      changes[key] = ids;
      continue;
    }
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
    config: capabilitiesSectionFrom(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
  });
}
