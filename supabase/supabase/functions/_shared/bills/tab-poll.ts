// The guest's poll of one accepted or paid bill, read as a tab: moves the
// ticket on, reissues its QR on ask, and reads its parts, credit and
// prepay tip (consumer-bill-get, MESITA-5448). MESITA-5452: `tabId` is the
// bill's id (the app's attempt and tab ids are one row now).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type PaymentSettings, readSettings } from "../business/payments-settings.ts";
import { moneyState } from "../wallet/money-state.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { readPlaceBalance, voucherOffer } from "../wallet/vouchers.ts";
import { prepayTip } from "./prepay-tip.ts";
import { billAsTab, callTabRpc, guestTabView, hashTabToken, mintTabToken, readBillParts, tabUrl } from "./tab.ts";
import { billState, billTicket, readBill } from "./pay-bill.ts";
import { endTicket } from "./pay-bill-end.ts";

/** Cash Payments as a bill that is already open reads it (MESITA-5647).
 *  Mesita's Pay Bill switch (`admin_pay_off`, MESITA-5557) stops a bill being
 *  OPENED (payBillOff, service-bill-open); no path after the open reads it,
 *  so a bill opened before the switch was set is still sent, accepted and
 *  paid. Its poll therefore reads the owner's Cash Payments switch alone and
 *  never calls cash unavailable because of Mesita's switch. */
export function openBillCashOk(settings: PaymentSettings): boolean {
  return moneyState({ ...settings, admin_pay_off: false }, null, null).cash;
}

/** One poll of `tabId` (a bill the guest accepted) by `user`; throws on a failed read. */
export async function pollGuestTab(
  admin: SupabaseClient,
  user: { id: string },
  input: { tabId: string; remint: boolean },
): Promise<Response> {
  const nowMs = Date.now();
  let bill = await readBill(admin, input.tabId);
  // A bill never accepted is no tab of this guest's (only a Pay makes one).
  if (!bill || bill.consumer_id !== user.id || !bill.tender) {
    return json({ ok: false, code: "not_found", error: "This tab is gone" }, 404);
  }
  // A live ticket past its clock ends here (the timer; its hold let go).
  if (bill.status === "accepted" && !bill.charging_at && Date.parse(bill.deadline_at) <= nowMs) {
    await endTicket(admin, bill, "timer");
    bill = (await readBill(admin, bill.id)) ?? bill;
  }

  let reminted: { token: string; qr_url: string } | null = null;
  if (input.remint) {
    const token = mintTabToken();
    const r = await callTabRpc(admin, "pay_bill_reissue_token", { p_bill_id: bill.id, p_consumer_id: user.id, p_token_hash: await hashTabToken(token) });
    if (r.ok === true) reminted = { token, qr_url: tabUrl(token) };
    console.log("[consumer-bill-get]", JSON.stringify({ outcome: r.ok === true ? "reissued" : r.code, bill_id: bill.id }));
  }

  const tab = billAsTab(bill);
  const paid = tab.status === "paid";
  const parts = await readBillParts(admin, bill);

  const [settings, placeRes, balance, cashbackRes] = await Promise.all([
    readSettings(admin, tab.place_id),
    readVoucherPlace(admin, tab.place_id),
    readPlaceBalance(admin, user.id, tab.place_id, tab.currency, tab.livemode),
    // The cashback an old paid bill earned before cashback went off
    // (MESITA-4747); the prepay tip takes it off the saving. The answer no
    // longer carries it (MESITA-6507). New bills earn none.
    paid
      ? admin
        .from("wallet_entries")
        .select("amount_cents")
        .eq("consumer_id", user.id)
        .eq("bill_id", tab.id)
        .eq("kind", "cashback")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (cashbackRes.error) throw new Error(`wallet_entries: ${cashbackRes.error.message}`);
  if (!placeRes.ok) throw new Error(placeRes.error);

  const cashbackCents = ((cashbackRes.data ?? []) as { amount_cents: number }[]).reduce((n, l) => n + (l.amount_cents > 0 ? l.amount_cents : 0), 0);
  // Paid: the screen stops polling, so this runs about once a receipt.
  let tip: ReturnType<typeof prepayTip> = null;
  if (paid && placeRes.place) {
    try {
      const offer = await voucherOffer(admin, placeRes.place, user.id, tab.livemode);
      tip = offer.currency === tab.currency
        ? prepayTip(
          tab.cash_bill_cents,
          cashbackCents,
          offer.sell.map((k) => ({ voucher: k, price_cents: offer.catalog[k].price_cents, credit_cents: offer.catalog[k].credit_cents })),
        )
        : null;
    } catch (err) {
      console.error("[consumer-bill-get] prepay_tip", err instanceof Error ? err.message : err);
    }
  }

  return json({
    ok: true,
    tab: guestTabView(tab, parts, {
      placeName: placeRes.place?.name ?? null,
      placePhoto: placeRes.place?.photo ?? null,
      spendableCents: Math.max(balance?.spendable_cents ?? 0, 0),
      // A billed tab was billed with the place code, so it is set.
      // Cash Payments (MESITA-3589), Mesita's Pay Bill switch aside: this
      // bill is open, and the server still takes its payment (MESITA-5647).
      cashOk: openBillCashOk(settings),
      ticket: billTicket(bill, nowMs),
      state: billState(bill, nowMs),
    }),
    prepay_tip: tip,
    ...(reminted ?? {}),
    server_now: new Date(nowMs).toISOString(),
  });
}
