// Payouts › From Mesita (MESITA-7762): what Mesita paid a place ahead for a
// forward sale (special_advances), as Business reads it. The money went by
// bank, outside Stripe, and staff recorded it (admin-special-advance-record),
// so it is never one of Stripe's payouts nor in their sums.
//
// Shown only to a client that sent `special: true` while the Special gate is
// on (special.ts specialShown), and only to the owner it was paid to: one
// recorded while a former owner's signature was in force is theirs, as a
// former owner's payouts are (MESITA-7108).
//
// Reads only; nothing here moves money. The bank reference, the reason staff
// closed one and who recorded it are never selected.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { SpecialAdvanceStatus } from "../admin/special-advances.ts";
import { errorMessage } from "../core/errors.ts";
import { specialShown } from "../wallet/special.ts";

/** One forward sale as the place reads it: what Mesita paid, the credit it
 *  sells for it and how much is sold. `recorded_at` is when staff recorded
 *  it, never the bank's own date. */
export type FromMesitaRow = {
  id: string;
  recorded_at: string;
  paid_cents: number;
  face_cents: number;
  sold_cents: number;
  currency: string;
  status: SpecialAdvanceStatus;
};

type AdvanceRow = Omit<FromMesitaRow, "recorded_at"> & { commerce_account_id: string; created_at: string };
type Signature = { commerce_account_id: string | null; signed_at: string; ended_at: string | null };

const COLUMNS = "id, commerce_account_id, paid_cents, face_cents, sold_cents, currency, status, created_at";

/** The advances recorded under one of the owner's own signatures, in the
 *  order given. Pure. */
export function ownAdvances(advances: readonly AdvanceRow[], signatures: readonly Signature[]): FromMesitaRow[] {
  const mine = (a: AdvanceRow) =>
    signatures.some((s) =>
      s.commerce_account_id === a.commerce_account_id &&
      Date.parse(s.signed_at) <= Date.parse(a.created_at) &&
      (s.ended_at === null || Date.parse(s.ended_at) > Date.parse(a.created_at))
    );
  return advances.filter(mine).map((a) => ({
    id: a.id,
    recorded_at: a.created_at,
    paid_cents: a.paid_cents,
    face_cents: a.face_cents,
    sold_cents: a.sold_cents,
    currency: a.currency.toUpperCase(),
    status: a.status,
  }));
}

/** `from_mesita` for the first page of Payouts, newest first; undefined when
 *  this caller is not shown Special, so the answer has no such key; null when
 *  it could not be read, which never takes Stripe's payouts off the page. */
export async function readFromMesita(
  admin: SupabaseClient,
  i: { placeId: string; livemode: boolean; marker: unknown; since: Date | null },
): Promise<FromMesitaRow[] | null | undefined> {
  try {
    if (!(await specialShown(admin, i.marker))) return undefined;
    const owner = await admin.from("place_members").select("consumer_id")
      .eq("place_id", i.placeId).eq("role", "owner").is("revoked_at", null).maybeSingle();
    if (owner.error) throw new Error(`place_members: ${owner.error.message}`);
    const ownerId = (owner.data as { consumer_id: string } | null)?.consumer_id;
    if (!ownerId) return [];
    let advances = admin.from("special_advances").select(COLUMNS).eq("place_id", i.placeId).eq("livemode", i.livemode);
    if (i.since) advances = advances.gte("created_at", i.since.toISOString());
    const [rows, signatures] = await Promise.all([
      advances.order("created_at", { ascending: false }).order("id", { ascending: true }),
      admin.from("loyalty_cards_contracts").select("commerce_account_id, signed_at, ended_at").eq("place_id", i.placeId).eq("owner_id", ownerId),
    ]);
    if (rows.error) throw new Error(`special_advances: ${rows.error.message}`);
    if (signatures.error) throw new Error(`loyalty_cards_contracts: ${signatures.error.message}`);
    return ownAdvances((rows.data ?? []) as AdvanceRow[], (signatures.data ?? []) as Signature[]);
  } catch (err) {
    console.error(`[business-place-payouts-get] from Mesita (${i.placeId}): ${errorMessage(err)}`);
    return null;
  }
}
