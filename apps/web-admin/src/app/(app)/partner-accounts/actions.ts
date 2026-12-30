"use server";

// Objects › Partner Accounts (MESITA-8171): a thin wrapper over
// admin-commerces-list, which keeps its stored name.

import type { PartnerState, PausedBy } from "@/lib/partner-state";
import { efInvoke } from "@/lib/supabase-ef";

export type StripeStage = "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted" | "confirm";

/** One account of a place, open or ended. */
export type PartnerAccount = {
  id: string;
  number: number;
  status: "open" | Exclude<PartnerState, "setting_up" | "selling" | "paused">;
  openedAt: string;
  terminatedAt: string | null;
  terminatedRole: "owner" | "staff" | null;
  settledAt: string | null;
  notRecoveredAt: string | null;
  owedCents: number | null;
  owedCurrency: string | null;
};

/** One place as admin-commerces-list returns it. */
export type Partner = {
  placeId: string;
  place: string;
  /** Null: the place has a Stripe account and no Partner account. */
  state: PartnerState | null;
  pausedBy: PausedBy | null;
  /** The newest one. */
  account: PartnerAccount | null;
  /** The ones before it, newest first. */
  history: PartnerAccount[];
  /** What Stripe last reported; `missing` is how many things it asks for. */
  stripe: { accountId: string; stage: StripeStage; missing: number; country: string | null } | null;
};

export async function listPartners(): Promise<{ ok: true; testMode: boolean; partners: Partner[] } | { ok: false; error: string }> {
  const r = await efInvoke<{ test_mode?: boolean; partners?: Partner[] }>("admin-commerces-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  // A server from before MESITA-8171 sends no places, only accounts.
  if (!Array.isArray(r.data.partners)) return { ok: false, error: "the server is still updating and does not send them yet" };
  return { ok: true, testMode: r.data.test_mode === true, partners: r.data.partners };
}
