// A place's Commerce accounts (MESITA-7123): numbered from 1, at most one
// open. Every signature, credit line, purchase, ledger entry, gift and payment
// names its own (commerce_account_id, stamped by the database).
//
// A read of live money or of the live signature keeps to the open account:
// OPEN_ACCOUNT in the select, and OPEN_ACCOUNT_STATUS filtered on "open". The
// rows of an account that is not open are history.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** The embed that joins a row to its Commerce account. */
export const OPEN_ACCOUNT = "commerce_accounts!inner(status)";
/** The column to filter on "open" beside OPEN_ACCOUNT. */
export const OPEN_ACCOUNT_STATUS = "commerce_accounts.status";

// A place whose last Commerce account ended (MESITA-7124) sells, signs and
// connects nothing until staff open its next one. The database refuses it on
// every row (commerce_account_ensure); these answer it in words first.

/** The refusal of every door that needs an open Commerce account. */
export const COMMERCE_ENDED = {
  ok: false,
  code: "commerce_account_terminated",
  error: "This place's Commerce account ended. Ask Mesita to open a new one.",
} as const;

/** The same, to a guest. */
export const COMMERCE_ENDED_GUEST = {
  ok: false,
  code: "commerce_account_terminated",
  error: "This restaurant's Commerce account ended, so its credit is locked.",
} as const;

/** Whether a database error is that refusal. Pure. */
export function isCommerceEndedError(message: string | null | undefined): boolean {
  return typeof message === "string" && message.startsWith("commerce_account_terminated");
}

/** Whether the place's last Commerce account is not open. A place that never
 *  had one is not ended. A failed read is false: the database still refuses. */
export async function commerceEnded(admin: SupabaseClient, placeId: string): Promise<boolean> {
  const { data, error } = await admin.from("commerce_accounts").select("status").eq("place_id", placeId)
    .order("number", { ascending: false }).limit(1).maybeSingle();
  if (error) {
    console.error("[commerce-accounts] status", error.message);
    return false;
  }
  const status = (data as { status?: unknown } | null)?.status;
  return typeof status === "string" && status !== "open";
}

/** The places whose Commerce account is active in this mode: the open account
 *  has held a credit line the owner accepted, ended or not (the rule that
 *  unlocks Commerce for the owner, MESITA-5865, on the open account alone).
 *  MESITA-7712: a line of either kind counts, on purpose. Guests spend credit
 *  sold under standard or Future Sales capacity the same way, by paying the bill;
 *  the SQL twin in catalog_rank_lanes and map_rank_lanes reads the same.
 *  `placeId` asks about one place. A failed read throws: a caller never takes
 *  money on an unknown answer (MESITA-7240). */
export async function commerceActivePlaces(admin: SupabaseClient, livemode: boolean, placeId?: string): Promise<Set<string>> {
  let q = admin.from("place_credit_lines").select(`place_id, ${OPEN_ACCOUNT}`)
    .eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("status", "approved").not("accepted_at", "is", null);
  if (placeId) q = q.eq("place_id", placeId);
  const { data, error } = await q.limit(placeId ? 1 : 5000);
  if (error) throw new Error(`place_credit_lines: ${error.message}`);
  return new Set(((data ?? []) as unknown as { place_id: string }[]).map((r) => r.place_id));
}
