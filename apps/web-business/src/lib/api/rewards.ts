"use server";

// One place's Rewards card (MESITA-7708): its settings and numbers, its
// members, the sheet the place prints, and what happened on its cards
// (Activity › Rewards, MESITA-7750).
// Server actions over business-rewards-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import type { MonitorPeriod } from "@/lib/monitor-period";
import type { RewardEventsPage } from "@/lib/reward-events";
import type { RewardMembers, Rewards, RewardSettings, RewardSheet, SheetLanguage } from "@/lib/rewards";
import { efInvoke } from "@/lib/supabase-ef";

export async function getRewards(placeId: string): Promise<Result<Rewards>> {
  const r = await efInvoke<{ ok: true } & Rewards>("business-rewards-get", { place_id: placeId });
  if (!r.ok) return fail(r);
  const { place, settings, stats, card_url, powered_by } = r.data;
  return { ok: true, data: { place, settings, stats, card_url, powered_by } };
}

/** `next` carries the `updated_at` the page read, null for a card never saved:
 *  a save over someone else's answers `stale` and writes nothing. */
export async function saveRewards(placeId: string, next: Omit<RewardSettings, "saved" | "visits_to_fill">): Promise<Result<RewardSettings>> {
  const r = await efInvoke<{ ok: true; settings: RewardSettings }>("business-rewards-save", { place_id: placeId, ...next });
  return r.ok ? { ok: true, data: r.data.settings } : fail(r);
}

export async function listRewardMembers(placeId: string, offset = 0): Promise<Result<RewardMembers>> {
  const r = await efInvoke<{ ok: true } & RewardMembers>("business-rewards-members-list", { place_id: placeId, offset });
  return r.ok ? { ok: true, data: { members: r.data.members, next_offset: r.data.next_offset } } : fail(r);
}

export async function listRewardEvents(placeId: string, period: MonitorPeriod | null, before: number | null = null): Promise<Result<RewardEventsPage>> {
  const r = await efInvoke<{ ok: true } & RewardEventsPage>("business-rewards-events-list", {
    place_id: placeId,
    ...(period ? { period } : {}),
    ...(before === null ? {} : { before }),
  });
  if (!r.ok) return fail(r);
  const { rows, next, total, timezone } = r.data;
  return { ok: true, data: { rows, next, total, timezone } };
}

export async function getRewardSheet(placeId: string, language: SheetLanguage): Promise<Result<RewardSheet>> {
  const r = await efInvoke<{ ok: true } & RewardSheet>("business-rewards-sheet-get", { place_id: placeId, language });
  if (!r.ok) return fail(r);
  const { file_name, pdf, svg, card_url } = r.data;
  return { ok: true, data: { file_name, pdf, svg, card_url } };
}
