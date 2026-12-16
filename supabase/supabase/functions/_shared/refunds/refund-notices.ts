// WHAT A GUEST HEARS ABOUT THEIR REFUND (MESITA-7131). SQL writes the Me ›
// Notifications row in the transaction that made it true (triggers of
// 20270203500000), each once:
//
//   refund_funded    the restaurant paid Mesita. Once per refund.
//   refund_not_recovered  Mesita could not recover the money and will not
//                    pay it (MESITA-7180). Once per refund.
//   refund_paid      the money was paid to their bank. Once per payout.
//   refund_returned  it did not reach their bank. Once per payout.
//   bank_changed     their bank account changed, so a guest who did not do it
//                    can say so. Once per change, whatever it pays.
//
// The first notice, that the credit locked, is credit_locked
// (_shared/business/commerce-notices.ts). Here each row becomes one push,
// switch guest_payouts, and the push claim sends each at most once however
// often this is asked. No push says an amount or a date: the ticket does.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { trimmedText } from "../core/input.ts";
import { errorMessage } from "../core/errors.ts";
import { type CatchUpSource, expoPost, OFFER_WINDOW_HOURS, type Post, type PushEvent, sendPush } from "../notifications/push.ts";
import { pushText, type PushTextKey } from "../notifications/push-text.ts";
import { isUuid } from "../places/place-id.ts";

const TEXT = {
  refund_funded: "refund.funded",
  refund_not_recovered: "refund.not_recovered",
  refund_paid: "refund.paid",
  refund_returned: "refund.returned",
  bank_changed: "payee.bank_changed",
} as const satisfies Record<string, PushTextKey>;
type RefundNoticeKind = keyof typeof TEXT;
const KINDS = Object.keys(TEXT) as RefundNoticeKind[];

/** One notice row as a push; null when it names no person or kind it knows,
 *  or a refund's names no refund. Pure. */
export function refundNoticeEvent(row: Record<string, unknown>): PushEvent | null {
  const kind = row.kind as RefundNoticeKind;
  const payload = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
  const id = trimmedText(row.id);
  const consumerId = trimmedText(row.consumer_id);
  const refundId = trimmedText(payload.refund_id);
  if (!KINDS.includes(kind) || !isUuid(id) || !isUuid(consumerId)) return null;
  if (kind !== "bank_changed" && !isUuid(refundId)) return null;
  const name = trimmedText(payload.place_name).slice(0, 80);
  return {
    notificationId: id,
    consumerId,
    eventType: "guest_payouts",
    subjectId: refundId || consumerId,
    message: (locale) => ({
      title: name || "Mesita",
      body: pushText(locale, TEXT[kind]),
      data: { kind, ...(refundId ? { refund_id: refundId } : {}) },
    }),
  };
}

/** Which rows: the refunds an account's payment is for, or the ones staff
 *  said are lost (`notRecoveredAccountId`), one payout's (`key`),
 *  or a guest's changed bank account. */
export type RefundNoticesOf = { commerceAccountId: string } | { notRecoveredAccountId: string } | { debtPaymentId: string } | { key: string } | { bankOf: string };

/** Pushes the rows just written. Never throws: the row is already there, and
 *  a push that fails is offered again when a device registers. */
export async function sendRefundNotices(admin: SupabaseClient, of: RefundNoticesOf, post: Post = expoPost): Promise<void> {
  try {
    if ("debtPaymentId" in of) {
      const paid = await admin.from("commerce_debt_payments").select("commerce_account_id").eq("id", of.debtPaymentId).maybeSingle();
      if (paid.error) throw new Error(paid.error.message);
      return paid.data ? await sendRefundNotices(admin, { commerceAccountId: String(paid.data.commerce_account_id) }, post) : undefined;
    }
    const recent = admin.from("consumer_notifications").select("id, consumer_id, kind, payload")
      .gte("created_at", new Date(Date.now() - OFFER_WINDOW_HOURS * 3_600_000).toISOString());
    const { data, error } = await ("bankOf" in of
      ? recent.eq("kind", "bank_changed").eq("consumer_id", of.bankOf)
      : "key" in of
      ? recent.in("kind", ["refund_paid", "refund_returned"]).eq("payload->>key", of.key)
      : "notRecoveredAccountId" in of
      ? recent.eq("kind", "refund_not_recovered").eq("payload->>commerce_account_id", of.notRecoveredAccountId)
      : recent.eq("kind", "refund_funded").eq("payload->>commerce_account_id", of.commerceAccountId));
    if (error) throw new Error(error.message);
    for (const row of Array.isArray(data) ? data : []) {
      const event = refundNoticeEvent(row as Record<string, unknown>);
      if (event) await sendPush(admin, event, post);
    }
  } catch (err) {
    console.error(`[refund-notices] ${JSON.stringify(of)}: ${errorMessage(err)}`);
  }
}

/** For a device that just registered: one source per kind. */
export const refundCatchUps: CatchUpSource[] = KINDS.map((kind) => ({
  kind,
  pick(_admin, consumerId, rows, _now, allowed, max) {
    if (!allowed("guest_payouts")) return Promise.resolve([]);
    const events = rows.map((r) => refundNoticeEvent({ id: r.id, consumer_id: consumerId, kind, payload: r.payload }));
    return Promise.resolve(events.filter((e): e is PushEvent => e !== null).slice(0, max));
  },
}));
