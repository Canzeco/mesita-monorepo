// Business › Payments: a place's Stripe state in this server's mode, one row or
// a page of ids (MESITA-3395, MESITA-3394). Split from payments.ts (MESITA-7042).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** A place's Stripe state for the admin console (MESITA-3395), three values:
 *  `none` (no `place_payment_accounts` row, or only a row from the other
 *  Stripe mode, which this server cannot charge through), `onboarding` (a
 *  row in the server's mode that cannot charge yet, restricted included) and
 *  `charging` (`charges_enabled` in the server's mode). `charging` is the one
 *  rule the voucher sale and the guest Pay mark read (`offerFrom` in
 *  vouchers.ts, chargesEnabledByPlace below), so the admin filter, the
 *  "Stripe" general state and the guest list can never disagree. */
export type StripeState = "none" | "onboarding" | "charging";

export function stripeStateOf(
  row: { charges_enabled?: unknown; livemode?: unknown } | null | undefined,
  livemode: boolean,
): StripeState {
  if (!row || row.livemode !== livemode) return "none";
  return row.charges_enabled === true ? "charging" : "onboarding";
}

/** Every requested place's StripeState, from one read for all the ids, no
 *  chunking: the caller chunks when its page can be large. `null` when the
 *  read fails, so a caller can say "unknown" instead of a false "none". The
 *  row is a snapshot, written by Business › Payments' refresh and the
 *  Connect receiver's account.updated (MESITA-3305). */
export async function stripeStateByPlace(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
): Promise<Map<string, StripeState> | null> {
  const out = new Map<string, StripeState>();
  if (ids.length === 0) return out;
  const { data, error } = await admin.from("place_payment_accounts").select("place_id, charges_enabled, livemode").in("place_id", ids);
  if (error) {
    console.error(`[payments] accounts read (${ids.length} ids): ${error.message}`);
    return null;
  }
  const rows = new Map<string, { charges_enabled?: unknown; livemode?: unknown }>();
  for (const row of (data ?? []) as { place_id: string; charges_enabled?: unknown; livemode?: unknown }[]) rows.set(row.place_id, row);
  for (const id of ids) out.set(id, stripeStateOf(rows.get(id), livemode));
  return out;
}

/** Which of these places can take payments now (MESITA-3394): the places
 *  stripeStateByPlace reads `charging`. `null` when the read fails. Readers:
 *  the guest list rows (withVouchersUpTo) and the Wallet. */
export async function chargesEnabledByPlace(
  admin: SupabaseClient,
  ids: string[],
  livemode: boolean,
): Promise<Set<string> | null> {
  const states = await stripeStateByPlace(admin, ids, livemode);
  if (!states) return null;
  const out = new Set<string>();
  for (const [id, state] of states) if (state === "charging") out.add(id);
  return out;
}
