// WHICH ACCOUNT (MESITA-7160, Pato: "every row in Activity must carry the
// Commerce account it belongs to, and its Stripe account"). Each row of a
// place's Activity answers `account`, and each list answers `accounts`, how
// many Commerce accounts the place has had: with one, the apps name it only in
// a row's detail; with more, on every row. place_activity_accounts and
// place_payout_accounts (20270202600000) hold the rules.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { MonitorKind } from "./monitor.ts";

/** The Commerce account a row happened on (its id and its number at the
 *  place, 1 first) and the Stripe account. Either half is null when the place
 *  had none then. */
export type RowAccount = { id: string | null; number: number | null; stripe_account_id: string | null };

/** The accounts of one page of rows. A side read: when it fails the list still
 *  goes out, with no row naming an account. */
export async function readActivityAccounts(
  admin: SupabaseClient,
  placeId: string,
  kind: MonitorKind | "bids",
  ids: string[],
): Promise<{ accounts: number; of: (id: unknown) => RowAccount | null }> {
  const none = { accounts: 0, of: () => null };
  if (!ids.length) return none;
  try {
    const { data, error } = await admin.rpc("place_activity_accounts", { p_place_id: placeId, p_kind: kind, p_ids: ids });
    if (error) throw new Error(error.message);
    const answer = (data ?? {}) as { count?: number; rows?: Record<string, RowAccount> };
    return { accounts: Number(answer.count ?? 0), of: (id) => answer.rows?.[String(id)] ?? null };
  } catch (err) {
    console.error(`[activity-accounts] kind=${kind} place=${placeId} error=${err instanceof Error ? err.message : err}`);
    return none;
  }
}
