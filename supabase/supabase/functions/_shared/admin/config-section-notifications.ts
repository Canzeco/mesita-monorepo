// _shared/admin/config-section-notifications.ts — the `notifications`
// section (MESITA-5697; Genesis L3, and M's Notifications row).
//
// One on/off switch per event type on app_config.notifications_config: on
// sends a push to the guest's phone, off does not. The in-app notification
// list shows every event either way. The event types and their defaults are
// code (PUSH_EVENTS in _shared/notifications/policy.ts), so READ owns a
// handler: beside each switch's state it names the event in words and its
// default, and the console draws its list from that instead of keeping a copy.
//
// WRITE is a per-switch merge that REFUSES rather than coerces: only the
// switches sent change, a value that is not true or false is a 400 (never
// quietly the default), and a name that is not an event type is a 400 too: a
// switch for an event nothing sends would look saved and decide nothing. The
// write is always conditional on `expectedUpdatedAt` (the `updatedAt` the
// page loaded), like `flags`: a page someone saved under, and a save that
// sends no stamp, answer 409 `config_conflict` and write nothing; a stamp
// that is not a timestamp is 400.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { jsonError, jsonOk } from "../core/http.ts";
import {
  isPushEventType,
  PUSH_EVENT_TYPES,
  PUSH_EVENTS,
  pushSwitchesFrom,
} from "../notifications/policy.ts";
import {
  readAppConfig,
  readExpectedUpdatedAt,
  stampRequired,
  writeAppConfig,
} from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";

/** Each switch as the console lists it: its name, the event, its default. */
function knownEvents() {
  return PUSH_EVENT_TYPES.map((name) => ({
    name,
    label: PUSH_EVENTS[name].label,
    default: PUSH_EVENTS[name].default,
  }));
}

function answer(row: Record<string, unknown>, section: ConfigSection): Response {
  return jsonOk({
    config: pushSwitchesFrom(row[section.column]),
    known: knownEvents(),
    updatedAt: row.updated_at,
  });
}

export async function readNotificationsSection(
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
  return answer(res.row, section);
}

export async function writeNotificationsSection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = readExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  if (expected.stamp === null) return stampRequired();
  const sent = ctx.body.config;
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return jsonError("config must be an object of event type: true | false", 400);
  }
  const changes = sent as Record<string, unknown>;
  for (const name of Object.keys(changes)) {
    if (!isPushEventType(name)) {
      return jsonError(
        `unknown event type "${name}": expected one of ${PUSH_EVENT_TYPES.join(", ")}`,
        400,
      );
    }
    if (typeof changes[name] !== "boolean") {
      return jsonError(`${name} must be true or false`, 400);
    }
  }

  const current = await readAppConfig(ctx.admin, section.column, `${section.column}_read`);
  if (!current.ok) return current.response;
  if (!current.row) return appConfigMissing();

  // Only switches someone saved are stored: one the console never touched
  // keeps reading its default from code. A stored name that is no longer an
  // event type is dropped.
  const blob = current.row[section.column];
  const stored = (blob && typeof blob === "object" && !Array.isArray(blob) ? blob : {}) as Record<string, unknown>;
  const next: Record<string, boolean> = {};
  for (const name of PUSH_EVENT_TYPES) {
    const value = Object.hasOwn(changes, name) ? changes[name] : Object.hasOwn(stored, name) ? stored[name] : undefined;
    if (typeof value === "boolean") next[name] = value;
  }

  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved.response;
  return answer(saved.row, section);
}
