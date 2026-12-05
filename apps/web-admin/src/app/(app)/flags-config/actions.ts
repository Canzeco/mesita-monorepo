"use server";

// Server actions for Configurations › Flags (MESITA-5537). Thin wrappers over
// the `flags` section of admin-config-get / admin-config-update, which read
// and write app_config.feature_flags. The server owns the list of flags and
// who reads each; no client touches the DB.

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

/** Saves only the flags named in `changes`; the server keeps the rest as stored. */
export async function updateFlags(changes: Record<string, boolean>): Promise<FlagsResult> {
  const r = await efInvoke<FlagsAnswer>("admin-config-update", { section: "flags", config: changes });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: flagRows(r.data), updatedAt: r.data.updatedAt ?? null };
}
