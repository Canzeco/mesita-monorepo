// A paid bill's push (MESITA-5809): its words, its switch, and its part of
// the catch-up. The sending itself (the switch, the claim, the three tries,
// Expo, the catch-up loop) is the one sender, ../notifications/push.ts
// (MESITA-5723).
//
// THE ROW. SQL writes it: pay_bill_pay, the one door that sets a bill paid,
// calls pay_bill_notify_paid in the same transaction, so the guest's Pay, the
// waiter's Receive and Business' cash Received each write it, once per bill
// (consumer_notifications_bill_paid_key), and a bill that ends unpaid writes
// none. Its payload names the place, amount_cents (what the guest paid:
// credits + cash + card), credit_cents and the currency.
//
// THE PUSH. The paths that can pay a bill (consumer-bill-answer's accept,
// service-bill-close's receive and received, business-cash-receive) ask for it
// after their answer, in the background: the row is read by its bill and
// handed to the sender, whose claim makes a second ask send nothing. Switch:
// bill_payment_completed (on by default). Its words are
// ../notifications/push-text.ts `bill.paid` in the device's language: the
// place's name is the title ("Mesita" when it has none) and the body is the
// amount as moneyLabel writes it, "MX$1,150 paid." The push's `data` never
// carries an amount. A row that names no amount is not pushed.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { DEFAULT_CURRENCY, moneyLabel } from "../core/money-label.ts";
import { type CatchUpSource, expoPost, type Post, type PushEvent, type PushMessage, sendPush } from "../notifications/push.ts";
import { type PushLocale, pushText } from "../notifications/push-text.ts";

export const BILL_PAID_KIND = "bill_paid";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Whole positive cents, or null. */
function cents(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}

/** What a bill_paid push says: the amount paid and its currency. */
export type BillPaidAmount = { amountCents: number; currency: string };

/** The amount a row's payload names; null when it names none. */
export function billPaidAmount(payload: Record<string, unknown>): BillPaidAmount | null {
  const amountCents = cents(payload.amount_cents);
  if (amountCents === null) return null;
  return { amountCents, currency: text(payload.currency) || DEFAULT_CURRENCY };
}

/** The locked-screen text in one language: the place's name over
 *  "MX$1,150 paid.". `data` holds short words only: the kind and the
 *  place's name, never an amount or an id. */
export function billPaidPushMessage(
  placeName: string | null,
  amount: BillPaidAmount,
  locale: PushLocale = "en",
): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: Record<string, string> = { kind: BILL_PAID_KIND };
  if (name && name !== "(unnamed)") data.place_name = name;
  const body = pushText(locale, "bill.paid", { amount: moneyLabel(amount.amountCents, amount.currency) });
  return { title: data.place_name ?? "Mesita", body, data };
}

/** One bill_paid row as a push; null when the row does not name what it needs. */
export function billPaidPushEvent(row: {
  notificationId: string;
  consumerId: string;
  payload: Record<string, unknown>;
}): PushEvent | null {
  const billId = text(row.payload.key);
  if (!UUID.test(row.notificationId) || !UUID.test(row.consumerId) || !UUID.test(billId)) return null;
  const amount = billPaidAmount(row.payload);
  if (!amount) return null;
  const placeName = text(row.payload.place_name) || null;
  return {
    notificationId: row.notificationId,
    consumerId: row.consumerId,
    eventType: "bill_payment_completed",
    subjectId: billId,
    message: (locale) => billPaidPushMessage(placeName, amount, locale),
  };
}

/** Whether a bill RPC's answer says the bill is paid: pay_bill_accept closes
 *  it (`status: closed`), pay_bill_receive pays it (`outcome: paid`),
 *  pay_bill_cash_receive answers `status: paid`. Pure. */
export function billPaidBy(r: Record<string, unknown>): boolean {
  if (r.ok !== true) return false;
  return r.status === "closed" || r.status === "paid" || r.outcome === "paid";
}

/** Push the bill_paid row of `billId`, if SQL wrote one. Never throws. The
 *  sender's claim makes a second call for the same bill send nothing. */
export async function sendBillPaidPush(admin: SupabaseClient, billId: string, post: Post = expoPost): Promise<void> {
  try {
    if (!UUID.test(billId)) return;
    const { data, error } = await admin.from("consumer_notifications")
      .select("id, consumer_id, payload")
      .eq("kind", BILL_PAID_KIND)
      .eq("payload->>key", billId)
      .maybeSingle();
    if (error || !data) return;
    const row = data as { id?: unknown; consumer_id?: unknown; payload?: unknown };
    const event = billPaidPushEvent({
      notificationId: text(row.id),
      consumerId: text(row.consumer_id),
      payload: (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>,
    });
    if (event) await sendPush(admin, event, post);
  } catch {
    console.error("[bill-paid-push] bill_paid not sent");
  }
}

/** The catch-up (a device registering): the window's bill_paid rows, newest
 *  first, at most `max`, while the switch is on. A bill the guest paid is
 *  news for the window. */
export const billPaidCatchUp: CatchUpSource = {
  kind: BILL_PAID_KIND,
  pick(_admin, consumerId, rows, _now, allowed, max) {
    if (!allowed("bill_payment_completed")) return Promise.resolve([]);
    const owed: PushEvent[] = [];
    for (const row of rows) {
      if (owed.length >= max) break;
      const event = billPaidPushEvent({ notificationId: row.id, consumerId, payload: row.payload });
      if (event) owed.push(event);
    }
    return Promise.resolve(owed);
  },
};
