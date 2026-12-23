"use server";

// One place's Rewards card (MESITA-7708): its settings and numbers, its
// members, and the sheet the place prints.
// Server actions over business-rewards-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import type { RewardMembers, Rewards, RewardSettings, RewardSheet, SheetLanguage } from "@/lib/rewards";
import { efInvoke } from "@/lib/supabase-ef";

export async function getRewards(placeId: string): Promise<Result<Rewards>> {
  const r = await efInvoke<{ ok: true } & Rewards>("business-rewards-get", { place_id: placeId });
  if (!r.ok) return fail(r);
  const { place, settings, stats, card_url, powered_by } = r.data;
  return { ok: true, data: { place, settings, stats, card_url, powered_by } };
}

/** `next` carries the `updated_at` the page read: a save over someone else's
 *  answers `stale` and writes nothing. */
export async function saveRewards(placeId: string, next: Omit<RewardSettings, "saved">): Promise<Result<RewardSettings>> {
  const { updated_at, ...settings } = next;
  const r = await efInvoke<{ ok: true; settings: RewardSettings }>("business-rewards-save", { place_id: placeId, ...settings, ...(updated_at ? { updated_at } : {}) });
  return r.ok ? { ok: true, data: r.data.settings } : fail(r);
}

export async function listRewardMembers(placeId: string, offset = 0): Promise<Result<RewardMembers>> {
  const r = await efInvoke<{ ok: true } & RewardMembers>("business-rewards-members-list", { place_id: placeId, offset });
  return r.ok ? { ok: true, data: { members: r.data.members, next_offset: r.data.next_offset } } : fail(r);
}

export async function getRewardSheet(placeId: string, language: SheetLanguage): Promise<Result<RewardSheet>> {
  const r = await efInvoke<{ ok: true } & RewardSheet>("business-rewards-sheet-get", { place_id: placeId, language });
  if (!r.ok) return fail(r);
  const { file_name, pdf, svg, card_url } = r.data;
  return { ok: true, data: { file_name, pdf, svg, card_url } };
}
