// A place's Stripe accounts besides the current one (MESITA-7108): at most one
// `pending`, being set up while the current one keeps selling, and the
// `archived` ones. The current account is payments.ts's; the swap is the
// database's (place_payment_account_promote), so a place never has two.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { type AccountRow, accountState, snapshotFromStripe, stripeStage } from "./payments.ts";

export type OtherAccountRow = {
  stripe_account_id: string;
  place_id: string;
  livemode: boolean;
  status: "pending" | "archived";
  owner_id: string | null;
};
const COLUMNS = "stripe_account_id, place_id, livemode, status, owner_id";

/** The row of this Stripe account, whatever its status, or null. */
export async function readOtherAccount(admin: SupabaseClient, accountId: string): Promise<OtherAccountRow | null> {
  const { data, error } = await admin.from("place_payment_accounts_other").select(COLUMNS).eq("stripe_account_id", accountId).maybeSingle();
  if (error) throw new Error(`place_payment_accounts_other: ${error.message}`);
  return (data as OtherAccountRow | null) ?? null;
}

/** The account this place is setting up, or null. */
export async function readPendingAccount(admin: SupabaseClient, placeId: string): Promise<OtherAccountRow | null> {
  const { data, error } = await admin.from("place_payment_accounts_other").select(COLUMNS)
    .eq("place_id", placeId).eq("status", "pending").maybeSingle();
  if (error) throw new Error(`place_payment_accounts_other: ${error.message}`);
  return (data as OtherAccountRow | null) ?? null;
}

/** How many other accounts the place ever had: what makes the next account's
 *  Stripe idempotency key new, and two taps' the same. */
export async function countOtherAccounts(admin: SupabaseClient, placeId: string): Promise<number> {
  const { count, error } = await admin.from("place_payment_accounts_other").select("stripe_account_id", { count: "exact", head: true }).eq("place_id", placeId);
  if (error) throw new Error(`place_payment_accounts_other: ${error.message}`);
  return count ?? 0;
}

/** Stores the account Stripe just created as the place's pending one. Two taps
 *  at once: the other tap's row answers. */
export async function storePendingAccount(
  admin: SupabaseClient,
  row: { stripe_account_id: string; place_id: string; livemode: boolean; owner_id: string | null; connected_by: string; account_country: string | null },
): Promise<OtherAccountRow> {
  const { data, error } = await admin.from("place_payment_accounts_other").insert({ ...row, status: "pending" }).select(COLUMNS).single();
  if (!error) return data as OtherAccountRow;
  if (error.code === "23505") {
    const now = await readPendingAccount(admin, row.place_id);
    if (now) return now;
  }
  throw new Error(`place_payment_accounts_other: ${error.message}`);
}

/** Puts away a pending account nobody will finish: a former owner's, or one
 *  from the other Stripe mode. */
export async function archivePendingAccount(admin: SupabaseClient, pending: OtherAccountRow, by: string): Promise<void> {
  const { error } = await admin.from("place_payment_accounts_other")
    .update({ status: "archived", archived_at: new Date().toISOString(), archived_by: by, archive_reason: "not_finished" })
    .eq("stripe_account_id", pending.stripe_account_id).eq("status", "pending");
  if (error) throw new Error(`place_payment_accounts_other: ${error.message}`);
}

type PendingView = { state: ReturnType<typeof accountState>; stage: ReturnType<typeof stripeStage>; requirements_due: number };

/** Asks Stripe about a pending account and, once it can take cards, makes it
 *  the place's current one. `view` is what the page shows while it cannot; null
 *  when the account is not the current owner's to finish. */
export async function checkPendingAccount(
  admin: SupabaseClient,
  stripe: StripeCall,
  pending: OtherAccountRow,
  livemode: boolean,
): Promise<{ promoted: boolean; view: PendingView | null }> {
  if (pending.livemode !== livemode) return { promoted: false, view: null };
  const snapshot = snapshotFromStripe(await stripe("GET", `accounts/${pending.stripe_account_id}`), livemode);
  if (snapshot.charges_enabled) {
    const { data, error } = await admin.rpc("place_payment_account_promote", { p_stripe_account_id: pending.stripe_account_id, p_snapshot: snapshot });
    if (error) throw new Error(`place_payment_account_promote: ${error.message}`);
    const answer = data as { ok: boolean; code?: string };
    // not_pending: the webhook and the page raced, and the other one swapped.
    if (answer.ok || answer.code === "not_pending") return { promoted: true, view: null };
    return { promoted: false, view: null };
  }
  const row: AccountRow = { place_id: pending.place_id, stripe_account_id: pending.stripe_account_id, ...snapshot };
  return { promoted: false, view: { state: accountState(row), stage: stripeStage(row), requirements_due: snapshot.requirements_due.length } };
}

/** The page's read: the place's pending account after asking Stripe. Never
 *  throws: a failed read shows no pending account. */
export async function syncPendingAccount(
  admin: SupabaseClient,
  stripe: StripeCall | null,
  placeId: string,
  livemode: boolean,
): Promise<{ promoted: boolean; view: PendingView | null }> {
  const none = { promoted: false, view: null };
  try {
    const pending = await readPendingAccount(admin, placeId);
    if (!pending || !stripe) return none;
    const { data, error } = await admin.from("place_members").select("consumer_id")
      .eq("place_id", placeId).eq("role", "owner").is("revoked_at", null).maybeSingle();
    if (error) throw new Error(`place_members: ${error.message}`);
    if (pending.owner_id !== ((data as { consumer_id: string } | null)?.consumer_id ?? null)) return none;
    return await checkPendingAccount(admin, stripe, pending, livemode);
  } catch (err) {
    console.error(`[payments-other-accounts] pending (${placeId}): ${errorMessage(err)}`);
    return none;
  }
}
