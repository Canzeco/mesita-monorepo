"use server";

// Objects › Commerces (MESITA-7368): a thin wrapper over admin-commerces-list.

import { efInvoke } from "@/lib/supabase-ef";

export type CommerceStatus = "open" | "payment_due" | "in_collection" | "clearing" | "settled";

/** One Commerce account as admin-commerces-list returns it. */
export type Commerce = {
  id: string;
  placeId: string;
  place: string;
  number: number;
  /** How many accounts the place has had, this one included. */
  of: number;
  status: CommerceStatus;
  openedAt: string;
  terminatedAt: string | null;
  terminatedRole: "owner" | "staff" | null;
  settledAt: string | null;
  notRecoveredAt: string | null;
  owedCents: number | null;
  owedCurrency: string | null;
  /** The place's Stripe account, on its newest Commerce account only. */
  stripe: { accountId: string; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean } | null;
};

export async function listCommerces(): Promise<
  { ok: true; testMode: boolean; commerces: Commerce[] } | { ok: false; error: string }
> {
  const r = await efInvoke<{ test_mode?: boolean; commerces?: Commerce[] }>("admin-commerces-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, testMode: r.data.test_mode === true, commerces: r.data.commerces ?? [] };
}
