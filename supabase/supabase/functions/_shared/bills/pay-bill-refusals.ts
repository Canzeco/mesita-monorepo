// Why a Pay Bill door says no: the bill-open gate (MESITA-5557) and the
// doors' refusal table.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { commerceActivePlaces } from "../business/commerce-accounts.ts";

/** THE BILL-OPEN GATE (MESITA-5557, MESITA-5605): Pay Bill is off at this
 *  place. Two switches of the same place_settings row, Mesita's above the
 *  owner's: `admin_pay_off` (written by admin-place-offers-set) and the
 *  owner's Pay Bill switch on Business › Offers, Visit Checkout, stored in
 *  `cash_payments` (written by business-payment-set; on at every place until
 *  an owner turns it off). service-bill-open asks before it opens a bill and
 *  refuses with `pay_off`. Only an explicit false of the owner's switch reads
 *  off: no row reads not set, as before. A failed read throws: the door
 *  answers 500 and opens nothing, never a bill on an unknown switch. */
export type PayBillOffBy = "mesita" | "owner";

/** Pure: who switched Pay Bill off in this row, Mesita first, or null. */
export function payBillOffBy(row: { admin_pay_off?: unknown; cash_payments?: unknown } | null | undefined): PayBillOffBy | null {
  if (row?.admin_pay_off === true) return "mesita";
  if (row?.cash_payments === false) return "owner";
  return null;
}

export async function readPayBillOff(admin: SupabaseClient, placeId: string): Promise<PayBillOffBy | null> {
  const { data, error } = await admin.from("place_settings").select("admin_pay_off, cash_payments").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return payBillOffBy(data as { admin_pay_off?: unknown; cash_payments?: unknown } | null);
}

/** Everything that stops a bill at an active place, the switches first, then
 *  Commerce (MESITA-7240, Pato 2026-12-17: a place with no Commerce account
 *  has no Pay Bill, cash included). null = a bill can open. */
export async function readPayBillClosed(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<PayBillOffBy | "commerce" | null> {
  const [offBy, active] = await Promise.all([readPayBillOff(admin, placeId), commerceActivePlaces(admin, livemode, placeId)]);
  return offBy ?? (active.has(placeId) ? null : "commerce");
}

export async function payBillOff(admin: SupabaseClient, placeId: string): Promise<boolean> {
  return (await readPayBillOff(admin, placeId)) !== null;
}

const REFUSALS: Record<string, [number, string]> = {
  pay_off: [409, "Pay Bill is off at this place"],
  code_gone: [404, "That code expired. Ask the guest to show their QR again."],
  gone: [404, "This bill is gone"],
  forbidden: [403, "This bill is for another place"],
  too_many: [409, "Too many bills for this guest. Wait a while."],
  // MESITA-5762: pay_bill_open took no slot of pay_bill_checkouts_per_guest_hour
  // (app_limits); the answer carries retry_at, when a slot frees.
  checkout_limit: [429, "This guest can't start another checkout right now. Try again later."],
  guest_busy: [409, "This guest has another bill open. Ask them to finish it first."],
  not_over: [409, "This bill is still open"],
  amount_required: [400, "Type the bill"],
  stale: [409, "The bill changed on another phone. Check it and try again."],
  accepted: [409, "The guest already accepted this bill"],
  // MESITA-7096: cash goes in order, the guest first.
  not_accepted: [409, "The guest hasn't tapped I paid yet"],
  expired: [409, "This bill expired"],
  ended: [409, "This ticket ended"],
  paid: [409, "This bill is already paid"],
  confirming: [409, "Payment in progress. This can take a few seconds."],
  live: [409, "This ticket is still running"],
  try_again: [503, "Couldn't cancel. Try again."],
  cancelled: [409, "This bill was cancelled"],
  declined: [409, "You declined this bill"],
  open: [409, "The waiter is still typing the bill"],
  quote_changed: [409, "The bill changed. Check it again."],
  too_many_open: [409, "You have another bill open. Finish it first."],
  already_final: [409, "This bill is no longer open"],
};

export function billRefusal(r: Record<string, unknown>): { status: number; body: Record<string, unknown> } {
  const code = typeof r.code === "string" ? r.code : "refused";
  const [status, error] = REFUSALS[code] ?? [409, "That did not go through. Try again."];
  const { ok: _ok, ...detail } = r;
  return { status, body: { ...detail, ok: false, code, error } };
}
