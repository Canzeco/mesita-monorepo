"use server";

// Objects › Stripes (MESITA-7756): a thin wrapper over admin-stripes-list.

import type { CommerceStatus } from "@/app/(app)/commerces/actions";
import { efInvoke } from "@/lib/supabase-ef";

export type StripeStage = "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted" | "confirm";

/** One place's Stripe account as admin-stripes-list returns it. */
export type StripeAccount = {
  placeId: string;
  place: string;
  accountId: string;
  stage: StripeStage;
  /** How many things Stripe asks for now. */
  missing: number;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  country: string | null;
  createdAt: string;
  /** The place's newest Commerce account; null: it has none. */
  commerce: CommerceStatus | null;
};

export async function listStripes(): Promise<
  { ok: true; testMode: boolean; stripes: StripeAccount[] } | { ok: false; error: string }
> {
  const r = await efInvoke<{ test_mode?: boolean; stripes?: StripeAccount[] }>("admin-stripes-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, testMode: r.data.test_mode === true, stripes: r.data.stripes ?? [] };
}
