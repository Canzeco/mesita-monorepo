"use server";

// Server actions for Configurations › Flags (MESITA-5537). Thin wrappers over
// the `flags` section of admin-config-get / admin-config-update, which read
// and write app_config.feature_flags. The server owns the list of flags and
// who reads each; no client touches the DB. A save must carry the `updatedAt`
// the page last saw: a page someone saved under, or one that holds no stamp,
// is refused with 409 instead of writing over that save (MESITA-5569,
// MESITA-5617). The stamp is the whole app_config row's, so a save of any other
// section also answers 409: then the section is read again, and when none of the
// flags being saved moved, the save is resent once on the fresh stamp
// (money-config.ts does the same, MESITA-6015).

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import { type FlagRow, flagRows, flagsUntouched } from "./flags";

type FlagsResult = ActionResult<{ config: FlagRow[]; updatedAt: string | null }>;

type FlagsAnswer = { config: unknown; known: unknown; updatedAt: string | null };

export async function getFlags(): Promise<FlagsResult> {
  const r = await efInvoke<FlagsAnswer>("admin-config-get", { section: "flags" });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: flagRows(r.data), updatedAt: r.data.updatedAt ?? null };
}

/** Shown when the save was refused: someone saved since this page loaded,
 *  or the page holds no stamp to save against. */
const CONFLICT = "Config changed, reload";

/**
 * Saves only the flags named in `changes`; the server keeps the rest as stored.
 * `expectedUpdatedAt` is the stamp the page last saw and is required: it is
 * always sent, null when the page holds none, and the server refuses a stale
 * or missing one with 409 and writes nothing (MESITA-5617, MESITA-5631).
 * `loaded` is what the page holds as stored: on a 409 under a real stamp, a
 * save whose own flags still read as loaded is resent once on the fresh stamp.
 */
export async function updateFlags(
  changes: Record<string, boolean>,
  expectedUpdatedAt: string | null,
  loaded: FlagRow[],
): Promise<FlagsResult> {
  const send = (stamp: string | null) =>
    efInvoke<FlagsAnswer>("admin-config-update", {
      section: "flags",
      config: changes,
      expectedUpdatedAt: stamp || null,
    });
  const conflict = (r: { status: number; code: string | null }) => r.status === 409 || r.code === "config_conflict";

  let r = await send(expectedUpdatedAt);
  if (!r.ok && conflict(r)) {
    // A page with no stamp is refused as it is: there is nothing it loaded to compare.
    if (!expectedUpdatedAt) return { ok: false, error: CONFLICT };
    const fresh = await efInvoke<FlagsAnswer>("admin-config-get", { section: "flags" });
    if (!fresh.ok || !fresh.data.updatedAt || !flagsUntouched(changes, loaded, flagRows(fresh.data))) {
      return { ok: false, error: CONFLICT };
    }
    r = await send(fresh.data.updatedAt);
    if (!r.ok && conflict(r)) return { ok: false, error: CONFLICT };
  }
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: flagRows(r.data), updatedAt: r.data.updatedAt ?? null };
}
