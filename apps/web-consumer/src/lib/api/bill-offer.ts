// The Pay Bill offer's doors (MESITA-5145): the buy (consumer-web-buy-voucher
// with `origin: "pay_bill"`), the purchase's status (read-only, never a replay
// of the buy) and the cancel behind "Pay by card instead".

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";
import type { VoucherCardStep } from "./wallet";
import type { VoucherKey } from "@mesita/place-profile";

export type PrepayStatus = "processing" | "requires_action" | "paid" | "failed" | "expired";

/** One voucher from the bill box. The request_id is billOfferRequestId's
 *  UUIDv5 (bill, voucher, card, attempt): a double tap finds the same purchase
 *  and never charges twice. */
export async function apiBuyBillPrepay(
  client: SupabaseClient,
  args: { placeId: string; requestId: string; cardId: string; voucher: VoucherKey; priceCents: number; creditCents: number },
): Promise<{ purchase_id: string; card: VoucherCardStep }> {
  return await invokeEF<{ purchase_id: string; card: VoucherCardStep }>(client, "consumer-web-buy-voucher", {
    place_id: args.placeId,
    request_id: args.requestId,
    card_pm_id: args.cardId,
    items: [{ voucher: args.voucher, qty: 1, expected_cents: { price_cents: args.priceCents, credit_cents: args.creditCents } }],
    origin: "pay_bill",
  });
}

/** Where a Prepay stands (consumer-web-get-voucher-purchase). */
export async function apiGetVoucherPurchase(client: SupabaseClient, purchaseId: string): Promise<PrepayStatus> {
  const r = await invokeEF<{ status: PrepayStatus }>(client, "consumer-web-get-voucher-purchase", { purchase_id: purchaseId });
  return r.status;
}

/** Cancels a Prepay still processing; "credited" when it had just gone through. */
export async function apiCancelVoucher(client: SupabaseClient, purchaseId: string): Promise<"cancelled" | "credited"> {
  const r = await invokeEF<{ result: "cancelled" | "credited" }>(client, "consumer-web-cancel-voucher", { purchase_id: purchaseId });
  return r.result;
}
