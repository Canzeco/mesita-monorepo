"use server";

// Server actions for Settings › Notifications (MESITA-5728). Thin wrappers over
// the `notifications` section of admin-config-get / admin-config-update, which
// read and write app_config.notifications_config (MESITA-5697). The server
// owns the event types, their order and their defaults; no client touches the
// DB. A save must carry the `updatedAt` the page last saw: a page someone
// saved under, or one that holds no stamp, is refused with 409 and nothing is
// written.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { type PushSwitchRow, pushSwitchRows } from "./switches";

type NotificationsResult = ActionResult<{ config: PushSwitchRow[]; updatedAt: string | null }>;

type NotificationsAnswer = { config: unknown; known: unknown; updatedAt: string | null };

export async function getNotifications(): Promise<NotificationsResult> {
  const r = await efInvoke<NotificationsAnswer>("admin-config-get", { section: "notifications" });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: pushSwitchRows(r.data), updatedAt: r.data.updatedAt ?? null };
}

/** Shown when the save was refused: someone saved since this page loaded,
 *  or the page holds no stamp to save against. */
const CONFLICT = "Someone saved these switches since this page loaded. Reload the page, then try again.";

/**
 * Saves one switch; the server keeps every other switch as stored.
 * `expectedUpdatedAt` is the stamp the page last saw and is always sent, null
 * when the page holds none: the server refuses a stale or missing one with 409
 * and writes nothing.
 */
export async function updateNotification(
  name: string,
  on: boolean,
  expectedUpdatedAt: string | null,
): Promise<NotificationsResult> {
  const r = await efInvoke<NotificationsAnswer>("admin-config-update", {
    section: "notifications",
    config: { [name]: on },
    expectedUpdatedAt: expectedUpdatedAt || null,
  });
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: CONFLICT };
    return { ok: false, error: r.error };
  }
  return { ok: true, config: pushSwitchRows(r.data), updatedAt: r.data.updatedAt ?? null };
}
