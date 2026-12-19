// The one writer module of cashback_defaults. Admin › Pricing' voucher half
// (admin-pricing-save, MESITA-6354) writes through writeVoucherPricingRow.
// The old package door, admin-cashback-defaults-save, and its stamps left
// with the Prepay preview card (MESITA-7319, MESITA-7334); the stored
// preview order stays and is read.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** The voucher half of Admin › Pricing (MESITA-6354) writes through here, so
 *  `cashback_defaults` keeps one writer module. `expectedUpdatedAt` null means
 *  no row yet: the patch is inserted. Answers the stored `updated_at`, or no
 *  row when the stamp no longer matches. */
export function writeVoucherPricingRow(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expectedUpdatedAt: string | null,
) {
  const q = expectedUpdatedAt
    ? admin.from("cashback_defaults").update(patch).eq("id", true).eq("updated_at", expectedUpdatedAt)
    : admin.from("cashback_defaults").upsert({ id: true, ...patch }, { onConflict: "id" });
  return q.select("updated_at").maybeSingle();
}
