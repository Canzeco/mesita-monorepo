// admin-voucher-sales-get · read voucher sales and disputes (MESITA-5448)
// and fold them by week with voucher-sales.ts. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAllCapped } from "./read-capped.ts";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { type DisputeInput, type SoldVoucher, voucherDisputes, voucherSalesByWeek, WINDOW_WEEKS, windowStartMs } from "./voucher-sales.ts";
import { readBonusTimes, readPlaceNames } from "./place-names.ts";
import { adminVoucherTicket, recentVoucherPurchases, TICKET_COLUMNS, type TicketPurchaseRow } from "./voucher-ticket.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { recordStripeFee, stripeFeeStore } from "../wallet/stripe-fee.ts";

/** A purchase this far along has really sold the voucher, refunded,
 *  disputed or still under review alike — the same set bill-offer stats
 *  reads (admin-bill-offer-stats-get). */
const SOLD = ["paid", "refunded", "partly_refunded", "needs_review"];
const TAG = "admin-voucher-sales-get";

// deno-lint-ignore no-explicit-any
type PageRead = (from: number, to: number) => PromiseLike<{ data: any; error: { message: string } | null }>;

function readAll<T>(where: string, page: PageRead) {
  return readAllCapped<T>(TAG, where, page);
}

const SALES_COLUMNS = "id, place_id, voucher, amount_cents, bonus_cents, currency, paid_at";
/** `refunded_cents`: how much of the price went back, so a part refund is
 *  never shown as a whole one (MESITA-5643). */
const DISPUTE_COLUMNS = `${SALES_COLUMNS}, status, dispute_status, disputed_at, refunded_cents`;

/** The weeks and the dispute alert, or a 500 when a purchase read fails. The
 *  place names and the bonus times are side reads: they never fail it. */
export async function readVoucherSales(admin: SupabaseClient): Promise<Response> {
  const nowMs = Date.now();
  const since = new Date(windowStartMs(nowMs)).toISOString();
  try {
    const [soldRead, disputedRead] = await Promise.all([
      readAll<SoldVoucher>("sold", (a, b) =>
        admin.from("wallet_purchases").select(SALES_COLUMNS).not("voucher", "is", null).in("status", SOLD).gte("paid_at", since)
          .order("paid_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
      readAll<DisputeInput>("disputed", (a, b) =>
        admin.from("wallet_purchases").select(DISPUTE_COLUMNS).not("voucher", "is", null).not("dispute_status", "is", null)
          .order("disputed_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
    ]);
    const sold = soldRead.rows;
    const disputed = disputedRead.rows;
    const [names, bonusTimes] = await Promise.all([
      readPlaceNames(admin, TAG, [...sold.map((p) => p.place_id), ...disputed.map((p) => p.place_id)]),
      readBonusTimes(admin, TAG, disputed.map((p) => p.id)),
    ]);
    const nameOf = (id: string) => names.get(id) ?? id;
    const weeks = voucherSalesByWeek(sold, nameOf, nowMs);
    const disputes = voucherDisputes(disputed, nameOf, nowMs, (id) => bonusTimes.get(id) ?? null);
    // MESITA-5603: the newest sold vouchers, each a ticket to open.
    const purchases = recentVoucherPurchases(sold, nameOf);
    return json({ ok: true, window_weeks: WINDOW_WEEKS, weeks, disputes, purchases, capped: soldRead.capped || disputedRead.capped });
  } catch (err) {
    console.error("[admin-voucher-sales-get]", errorMessage(err));
    return json({ ok: false, error: "Couldn't read the voucher sales numbers" }, 500);
  }
}

const TICKET_SELECT = `${TICKET_COLUMNS}, livemode, stripe_account_id, stripe_payment_intent_id`;
type TicketRead = TicketPurchaseRow & { livemode: boolean; stripe_account_id: string | null; stripe_payment_intent_id: string | null };

/** One voucher purchase as the admin ticket (MESITA-5603): the owner's
 *  breakdown plus Stripe's fee and Mesita's net. A paid purchase with no
 *  stored Stripe fee asks Stripe once, here, and stores what it reports
 *  (stripe-fee.ts); when Stripe has none to give, the ticket answers null,
 *  never a number of its own. 404 for an id that is no voucher purchase. */
export async function readVoucherTicket(admin: SupabaseClient, purchaseId: string): Promise<Response> {
  try {
    const read = async (): Promise<TicketRead | null> => {
      const { data, error } = await admin.from("wallet_purchases").select(TICKET_SELECT).eq("id", purchaseId).not("voucher", "is", null).maybeSingle();
      if (error) throw new Error(`purchase_read: ${error.message}`);
      return (data as TicketRead | null) ?? null;
    };
    let row = await read();
    if (!row) return json({ ok: false, code: "gone", error: "No such voucher purchase" }, 404);
    const key = paymentsStripeKey();
    if (row.stripe_fee_cents == null && row.paid_at && row.stripe_payment_intent_id && row.stripe_account_id && key && row.livemode === paymentsLivemode()) {
      const outcome = await recordStripeFee(stripeFeeStore(admin), stripeClient(key), {
        paymentIntent: row.stripe_payment_intent_id,
        account: row.stripe_account_id,
      });
      if (outcome === "recorded" || outcome === "already") row = (await read()) ?? row;
    }
    const [names, bonus] = await Promise.all([
      readPlaceNames(admin, TAG, [row.place_id]),
      // The owner read's filters (monitor-list.ts readVoucherMoney), so the
      // two answers come from literally the same query.
      admin.from("wallet_entries").select("purchase_id, available_at").eq("place_id", row.place_id).eq("livemode", row.livemode).eq("kind", "bonus")
        .in("purchase_id", [row.id]),
    ]);
    if (bonus.error) throw new Error(`bonus_read: ${bonus.error.message}`);
    const entries = (bonus.data ?? []) as Array<{ purchase_id: string | null; available_at: string }>;
    return json({ ok: true, ticket: adminVoucherTicket(row, entries, names.get(row.place_id) ?? row.place_id, Date.now()) });
  } catch (err) {
    console.error("[admin-voucher-sales-get] ticket", errorMessage(err));
    return json({ ok: false, error: "Couldn't read the voucher ticket" }, 500);
  }
}
