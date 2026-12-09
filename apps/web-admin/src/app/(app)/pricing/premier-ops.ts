"use server";

// Admin › Pricing › Premier subscriptions (MESITA-6465): a thin wrapper over
// admin-premier-ops. The server checks Stripe, refuses what is unsafe and
// writes the audit row; this only carries the body and the answer.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import type { PremierOpsRow } from "./premier-ops-rules";

export async function listPremierSubscriptions(placeId: string | null): Promise<ActionResult<{ rows: PremierOpsRow[]; livemode: boolean; stripe_ready: boolean }>> {
  const r = await efInvoke<{ rows: PremierOpsRow[]; livemode: boolean; stripe_ready: boolean }>("admin-premier-ops", {
    action: "list",
    ...(placeId ? { place_id: placeId } : {}),
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, rows: r.data.rows, livemode: r.data.livemode, stripe_ready: r.data.stripe_ready };
}

export type OpsAnswer = { outcome?: string; error_code?: string | null };

export async function resyncPremierSubscription(rowId: string): Promise<ActionResult<OpsAnswer>> {
  const r = await efInvoke<OpsAnswer>("admin-premier-ops", { action: "resync", row_id: rowId });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, outcome: r.data.outcome, error_code: r.data.error_code ?? null };
}

export async function releasePremierReservation(rowId: string, note: string): Promise<ActionResult> {
  const r = await efInvoke<unknown>("admin-premier-ops", { action: "release_reservation", row_id: rowId, note });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true };
}

export async function setPremierTierOverride(rowId: string, tier: 1 | 2 | null, until: string | null, note: string): Promise<ActionResult> {
  const r = await efInvoke<unknown>("admin-premier-ops", { action: "set_tier_override", row_id: rowId, tier, until, note });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true };
}
