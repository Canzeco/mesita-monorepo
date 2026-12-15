"use server";

// General › Waiter phones: list, pair and unpair.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";

// ── Waiter phones (MESITA-6780: only a paired phone scans guests and charges) ─

export type WaiterPhone = { id: string; label: string; paired_at: string; last_seen_at: string | null };

export type WaiterPhones = { canManage: boolean; phones: WaiterPhone[] };

/** The place's paired waiter phones; any member reads, owner and staff manage. */
export async function listWaiterPhones(placeId: string): Promise<Result<WaiterPhones>> {
  const r = await efInvoke<{ can_manage?: boolean; phones?: WaiterPhone[] }>("business-waiter-phones-list", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: { canManage: r.data.can_manage === true, phones: r.data.phones ?? [] } };
}

/** A one-phone pairing link, good 15 minutes (owner and staff; 409 too_many). */
export async function startWaiterPairing(placeId: string): Promise<Result<{ pairUrl: string; expiresAt: string }>> {
  const r = await efInvoke<{ pair_url: string; expires_at: string }>("business-waiter-pair-start", { place_id: placeId });
  if (!r.ok) return fail(r);
  return { ok: true, data: { pairUrl: r.data.pair_url, expiresAt: r.data.expires_at } };
}

/** Unpairs a waiter phone, which is signed out at once. */
export async function removeWaiterPhone(placeId: string, phoneId: string): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-waiter-phone-remove", { place_id: placeId, phone_id: phoneId });
  if (!r.ok) return fail(r);
  return { ok: true, data: null };
}
