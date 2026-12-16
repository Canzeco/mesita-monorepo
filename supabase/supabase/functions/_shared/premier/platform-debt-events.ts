// A Commerce debt's events on Mesita's own account (MESITA-7128): its
// Checkout completed or expired, its charge refunded, disputed, or a dispute
// closed. They share their types with Premier's, so the payment is found
// first, by metadata.payment_id or, for a dispute (which carries none), by
// PaymentIntent, and it runs in the PAYMENTS universe. The event only names
// the payment: commerce-debt-sync.ts reads Stripe.

import type { EventAnswer } from "../wallet/connect-event-shape.ts";
import { COMMERCE_DEBT_KIND, DEBT_PAYMENT_COLUMNS, type DebtPaymentRow, syncDebtPayment } from "../business/commerce-debt-sync.ts";
import { isUuid } from "../places/place-id.ts";
import { failed, ignored, type PlatformDeps, type PlatformEvent } from "./platform-event-deps.ts";
import { metadataOf, paymentIntentOf } from "./platform-event-target.ts";

const DEBT_EVENT_TYPES: ReadonlySet<string> = new Set([
  "checkout.session.completed",
  "checkout.session.expired",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
]);

type Named = DebtPaymentRow | "unknown_row";

/** The debt payment an event names; null for every other event. */
export async function debtPaymentOf(deps: PlatformDeps, event: PlatformEvent): Promise<Named | null> {
  if (!DEBT_EVENT_TYPES.has(event.type)) return null;
  const object = event.data?.object ?? {};
  const meta = metadataOf(object);
  const pi = paymentIntentOf(object);
  const rows = () => deps.admin.from("commerce_debt_payments").select(DEBT_PAYMENT_COLUMNS);
  if (meta.mesita_kind === COMMERCE_DEBT_KIND) {
    if (!isUuid(meta.payment_id)) return "unknown_row";
    const { data, error } = await rows().eq("id", meta.payment_id).maybeSingle();
    if (error) throw new Error(`commerce_debt_payments: ${error.message}`);
    return (data as DebtPaymentRow | null) ?? "unknown_row";
  }
  if (!pi || !event.type.startsWith("charge.dispute.")) return null;
  const { data, error } = await rows().eq("stripe_payment_intent_id", pi).maybeSingle();
  if (error) throw new Error(`commerce_debt_payments: ${error.message}`);
  return data as DebtPaymentRow | null;
}

/** One event's work, behind the replay guard. */
export async function debtEvent(deps: PlatformDeps, event: PlatformEvent, row: Named, tag: string): Promise<EventAnswer> {
  if (row === "unknown_row") {
    console.error("[platform-events] unknown_row", tag);
    return ignored("unknown_row");
  }
  const session = event.type.startsWith("checkout.session.") ? event.data?.object ?? {} : {};
  const result = await syncDebtPayment(deps.admin, deps.payments!.stripe, row, typeof session.id === "string" ? session.id : null);
  const status = result?.status ?? row.status;
  if (event.type === "checkout.session.completed" && session.payment_status === "paid" && status === "open") {
    return failed(event, "still_open", `commerce_debt payment ${row.id} is still open`);
  }
  return { status: 200, body: { ok: true, kind: COMMERCE_DEBT_KIND, payment_id: row.id, outcome: status, account: result?.account_status ?? null } };
}
