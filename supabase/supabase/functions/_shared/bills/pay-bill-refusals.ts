// Why a Pay Bill door says no: the bill-open gate (MESITA-5557) and the
// doors' refusal table.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { commerceActivePlaces } from "../business/commerce-accounts.ts";

/** THE BILL-OPEN GATE (MESITA-5557): Pay Bill is off at this place. One
 *  switch, Mesita's: `place_settings.admin_pay_off` (written by
 *  admin-place-offers-set). service-bill-open asks before it opens a bill and
 *  refuses with `pay_off`. No row reads not set. A failed read throws: the
 *  door answers 500 and opens nothing, never a bill on an unknown switch.
 *  THE OWNER HAS NO SWITCH (MESITA-7661, Pato 2026-12-22: Pay Bill is always
 *  on; guests spend their credits by paying the bill). The stored
 *  `cash_payments` column, the owner's switch of MESITA-5605, is not read
 *  here: business-payment-set refuses turning it Off (MESITA-7557) and the
 *  MESITA-7661 migration turned every stored Off back on. */
export type PayBillOffBy = "mesita";

/** Pure: who switched Pay Bill off in this row, or null. */
export function payBillOffBy(row: { admin_pay_off?: unknown; [other: string]: unknown } | null | undefined): PayBillOffBy | null {
  return row?.admin_pay_off === true ? "mesita" : null;
}

export async function readPayBillOff(admin: SupabaseClient, placeId: string): Promise<PayBillOffBy | null> {
  const { data, error } = await admin.from("place_settings").select("admin_pay_off").eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_settings: ${error.message}`);
  return payBillOffBy(data as { admin_pay_off?: unknown } | null);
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
