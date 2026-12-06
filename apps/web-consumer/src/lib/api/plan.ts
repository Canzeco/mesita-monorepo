// Me › Plan's three doors (MESITA-3870): read, Upgrade (Stripe Checkout, the
// Mesita One plan at US$1 a month, PRO_PRICE_CENTS), Cancel (stop renewing).
// The wire keeps "premium": it is the database constraint's value. The server decides everything; this file
// only calls it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";

export type GuestPlanView = {
  plan: "free" | "premium";
  /** Mesita One given by Mesita, not paid: no Cancel. */
  granted: boolean;
  cap: number;
  used: number;
  price_cents: number;
  currency: string;
  /** The end of the paid month (ISO), on a paid Mesita One. */
  paid_until: string | null;
  cancel_at_period_end: boolean;
  /** Checkout's return: "paid" once Stripe says so, "failed" when it never
   *  will; absent when Stripe could not be read. */
  confirmed?: "paid" | "pending" | "failed";
  /** The admin testing switch lifts every cap (MESITA-4393). Absent when
   *  the server could not read it, or before the EF carried it. */
  cap_lifted?: boolean;
  /** An operator set this guest's cap, so Mesita One would not change it. */
  cap_override?: boolean;
  /** Who the agent calls is a test number or this guest's phone (MESITA-5000).
   *  Absent when the server could not read it: the form stays at three steps. */
  test_call?: boolean;
};

export async function apiGetPlan(
  client: SupabaseClient,
  sessionId?: string,
  opts: { light?: boolean } = {},
): Promise<GuestPlanView> {
  return await invokeEF<GuestPlanView>(client, "consumer-plan-get", {
    ...(sessionId ? { session_id: sessionId } : {}),
    // The reserve form's read skips the Stripe sync (MESITA-4393).
    ...(opts.light ? { light: true } : {}),
  });
}

/** Opens Checkout for Mesita One, or turns a cancelled plan's renewal back on
 *  (`resumed`). A refusal throws an EFError with its `code`. */
export async function apiStartPlan(
  client: SupabaseClient,
  returnUrl: string,
): Promise<{ url?: string; resumed?: boolean }> {
  return await invokeEF<{ url?: string; resumed?: boolean }>(
    client,
    "consumer-plan-start",
    { return_url: returnUrl },
  );
}

export async function apiCancelPlan(
  client: SupabaseClient,
): Promise<{ paid_until: string | null }> {
  return await invokeEF<{ paid_until: string | null }>(
    client,
    "consumer-plan-cancel",
    {},
  );
}
