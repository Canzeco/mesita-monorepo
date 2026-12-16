"use server";

// Server actions for Discovery (Params). Thin wrappers over the admin-* Edge
// Functions via the Result-style efInvoke (never throws) — same contract as
// the other config pages' actions.
//
// Backed by the `discovery` section of admin-config-get /
// admin-config-update, which read and write the discovery_config jsonb on
// the public.app_config singleton. No client ever touches the DB.
//
// THE WRITE (MESITA-4454). Each card saves only its own slices, laid over a
// fresh read of the live blob, and the server lays that again over what it
// stores (`params` and `map` merge one level down), so no card can erase
// another card's keys, and an unknown key survives (H-2). Every save carries
// `expectedUpdatedAt`, the stamp the page last saw: the server refuses a
// stale page, and a save with no stamp, with 409 `config_conflict` and writes
// nothing (H-3, DX-g, MESITA-5631); a stamp moved only by a save that left
// the card's own slices as it loaded them is taken from the fresh read
// (MESITA-6015). After a save the answer
// must carry what was written, or the server that took it is an older build
// that dropped it.

import type { ActionResult } from "@/lib/action-result";
import { isRecord } from "@/lib/config-coerce";
import { efInvoke } from "@/lib/supabase-ef";
import {
  coerceConfig,
  type DiscoveryConfig,
  type DiscoverySlice,
  laySlices,
  RECIPE_ROWS,
  sameSlices,
  socialLikesError,
} from "./catalog";

type GetDiscoveryConfigResult = ActionResult<{
  config: DiscoveryConfig;
  updatedAt: string | null;
  /** The voice Memo uses when none is saved (Configurations › Memo); null
   *  from a server build that does not send it. */
  memoDefaultVoice: string | null;
}>;

export async function getDiscoveryConfig(): Promise<GetDiscoveryConfigResult> {
  const r = await efInvoke<{ config: unknown; updatedAt: string | null; memoDefaultVoice?: string }>(
    "admin-config-get",
    { section: "discovery" },
  );
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    config: coerceConfig(r.data.config),
    updatedAt: r.data.updatedAt ?? null,
    memoDefaultVoice: r.data.memoDefaultVoice ?? null,
  };
}

type UpdateDiscoveryConfigResult = ActionResult<{
  config: DiscoveryConfig;
  updatedAt: string | null;
}>;

/** Shown when the row moved since the page read it, or the page holds no
 *  stamp to save against (409 config_conflict). */
const CONFLICT = "Config changed, reload";
/** Shown when the answer lacks a slice just written: an older server build
 *  took the save and dropped it. */
const OLDER_SERVER = "Saved by an older server, retry";
/** A Feeds save whose answer blanks a Map batch: the Edge Function is the
 *  build before MESITA-5151 (it lands minutes after the admin). The other
 *  fields were stored. */
const OLDER_SERVER_LANES = "The three lanes need the new server; retry in a few minutes";

/** Every slice the save wrote is in the server's answer (H-2). Only the
 *  MESITA-4454 slices can be missing: an older build dropped them. */
function carriesWrittenSlices(raw: unknown, keys: ReadonlySet<DiscoverySlice>): boolean {
  const params = isRecord(raw) && isRecord(raw.params) ? raw.params : {};
  if ((keys.has("lanes") || keys.has("feeds")) && !isRecord(params.recipes)) return false;
  if (keys.has("feeds") && !isRecord(params.mix)) return false;
  return true;
}

/** A Lanes or Feeds save's answer holds every lane: the build before
 *  MESITA-5162 knew only the twelve old rows and dropped Nearby, Popular
 *  and Premier; the build before MESITA-5176 knew one Premier row. Read on the raw answer, before `coerceConfig` fills a
 *  missing row with its default. */
function keepsEveryLane(raw: unknown): boolean {
  const params = isRecord(raw) && isRecord(raw.params) ? raw.params : {};
  const recipes = isRecord(params.recipes) ? params.recipes : {};
  return RECIPE_ROWS.every((row) => {
    const r = recipes[row];
    return isRecord(r) && typeof r.batch === "number" && Number.isFinite(r.batch);
  });
}

/**
 * Saves the slices named, laid over a fresh read. `expectedUpdatedAt` is the
 * stamp the page last saw and is required: it is always sent, null when the
 * page holds none, and the server answers that with 409 (MESITA-5631).
 *
 * `loaded` is what the card holds as stored. The stamp is the whole
 * app_config row's, so a save of another section (Flags, Money) or of an older
 * stamp's card moves it too. When the fresh read already carries a newer stamp
 * and the card's own slices still read as `loaded`, nobody touched them: the
 * save goes on the fresh stamp, and the server's own 409 still guards the gap
 * between that read and the write (the money-config.ts pattern, MESITA-6015).
 */
export async function updateDiscoveryConfig(
  config: DiscoveryConfig,
  slices: DiscoverySlice[],
  expectedUpdatedAt: string | null,
  loaded?: DiscoveryConfig,
): Promise<UpdateDiscoveryConfigResult> {
  const keys = new Set(slices);
  // Refused here, before any read or write, with the field's name and range
  // (MESITA-5693). The server refuses the same values with its own message.
  if (keys.has("social")) {
    const refused = socialLikesError(config.social);
    if (refused) return { ok: false, error: refused };
  }
  const live = await getDiscoveryConfig();
  if (!live.ok) return live;
  const next = laySlices(live.config, config, slices);
  const stamp =
    expectedUpdatedAt &&
    loaded &&
    live.updatedAt &&
    live.updatedAt !== expectedUpdatedAt &&
    sameSlices(loaded, live.config, slices)
      ? live.updatedAt
      : expectedUpdatedAt;
  const r = await efInvoke<{ config: unknown; updatedAt: string | null }>(
    "admin-config-update",
    {
      section: "discovery",
      config: next,
      expectedUpdatedAt: stamp || null,
    },
  );
  if (!r.ok) {
    if (r.status === 409 || r.code === "config_conflict") return { ok: false, error: CONFLICT };
    return { ok: false, error: r.error };
  }
  if (!carriesWrittenSlices(r.data.config, keys)) return { ok: false, error: OLDER_SERVER };
  if ((keys.has("lanes") || keys.has("feeds")) && !keepsEveryLane(r.data.config)) {
    return { ok: false, error: OLDER_SERVER_LANES };
  }
  return { ok: true, config: coerceConfig(r.data.config), updatedAt: r.data.updatedAt ?? null };
}
