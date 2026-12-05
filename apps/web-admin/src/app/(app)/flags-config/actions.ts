"use server";

// Server actions for Configurations › Flags (MESITA-5537). Thin wrappers over
// the `flags` section of admin-config-get / admin-config-update, which read
// and write app_config.feature_flags. The server owns the list of flags and
// who reads each; no client touches the DB. A save carries the `updatedAt`
// the page last saw, so a page someone saved under is refused with 409
// instead of writing over that save (MESITA-5569).

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { type FlagRow, flagRows } from "./flags";

type FlagsResult = ActionResult<{ config: FlagRow[]; updatedAt: string | null }>;

type FlagsAnswer = { config: unknown; known: unknown; updatedAt: string | null };

export async function getFlags(): Promise<FlagsResult> {
  const r = await efInvoke<FlagsAnswer>("admin-config-get", { section: "flags" });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: flagRows(r.data), updatedAt: r.data.updatedAt ?? null };
}

/** Shown when the save was refused: someone saved since this page loaded. */
const CONFLICT = "Config changed, reload";

/**
 * Saves only the flags named in `changes`; the server keeps the rest as stored.
 * `expectedUpdatedAt` is the stamp the page last saw: a stale one is refused.
 */
export async function updateFlags(
  changes: Record<string, boolean>,
  expectedUpdatedAt: string | null,
): Promise<FlagsResult> {
  const r = await efInvoke<FlagsAnswer>("admin-config-update", {
    section: "flags",
    config: changes,
    ...(expectedUpdatedAt ? { expectedUpdatedAt } : null),
  });
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: CONFLICT };
    return { ok: false, error: r.error };
  }
  return { ok: true, config: flagRows(r.data), updatedAt: r.data.updatedAt ?? null };
}
