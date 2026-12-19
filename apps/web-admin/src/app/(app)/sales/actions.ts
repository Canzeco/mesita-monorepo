"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";

/** One Stripe balance entry, as admin-stripe-entries-list returns it. */
export type StripeEntry = {
  id: string;
  at: string;
  type: string;
  description: string | null;
  /** Mesita, or the place whose Stripe account it is on. */
  account: string;
  amount_cents: number;
  fee_cents: number;
  net_cents: number;
  currency: string;
  status: string;
  test: boolean;
  url: string;
};

export type StripeEntryPage = {
  rows: StripeEntry[];
  next: string | null;
  /** Accounts Stripe did not answer for; the next page asks them again. */
  incomplete: string[];
  /** Accounts Stripe does not let Mesita read. */
  unavailable: string[];
  connect_url: string;
};

/** Fifty entries, newest first. */
export async function listStripeEntries(before: string | null = null): Promise<ActionResult<{ page: StripeEntryPage }>> {
  const r = await efInvoke<StripeEntryPage>("admin-stripe-entries-list", before ? { before } : {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, page: r.data };
}
