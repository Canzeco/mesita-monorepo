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
