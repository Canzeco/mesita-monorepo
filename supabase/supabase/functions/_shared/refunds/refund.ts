// The guest's Refund (MESITA-7131): what Mesita owes one guest because the
// Merchant account of a place ended with their credit in it. It is not a
// refund of the sale: the place owes Mesita a debt by contract, and Mesita
// passes it on once the place paid. One commerce_refunds row per guest per
// ended account.
//
// WHERE IT STANDS IS WORKED OUT HERE AND NOWHERE ELSE, never stored. The keys
// are the ticket catalog's (_shared/tickets/catalog.ts, type refund). Staff
// see the same word as the guest.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { PayeeRow } from "../payouts/payee.ts";
import { type PayoutRow, payoutState } from "../payouts/payout.ts";
import type { TicketStatusKey } from "../tickets/catalog.ts";

type RefundState = TicketStatusKey<"refund">;

/** One row of commerce_refund_facts. */
export type RefundFacts = {
  refund_id: string;
  /** Null: the sender of an unclaimed gift is gone; nobody can be paid. */
  consumer_id: string | null;
  commerce_account_id: string;
  place_id: string;
  amount_cents: number;
  /** Lowercase. */
  currency: string;
  ended_at: string;
  account_status: string;
  /** Staff said the place's debt could not be recovered (MESITA-7180). */
  not_recovered_at: string | null;
  place_paid_at: string | null;
  /** The day Stripe says the place's money is in Mesita's hands. */
  available_on: string | null;
  payee: Pick<PayeeRow, "ready" | "stripe_payout_method_id"> | null;
  /** The last payout opened for it. */
  payout: PayoutRow | null;
};

/** A refund's one state, with why when it needs a person (`reason`, the
 *  payout's code). Null: nothing is owed any more, so there is no ticket.
 *    waiting      the place has not paid, staff collecting it or not
 *    not_recovered  staff could not recover the money, and Mesita does not
 *                 pay it in the place's stead
 *    clearing     it paid, and Stripe has not released the money
 *    needs_bank   the guest adds a bank account, or fixes the one that failed
 *    ready        staff can press Pay
 *    on_its_way   with Stripe
 *    paid         Stripe posted it to the bank
 *    problem      Mesita fixes it
 *  Money already with Stripe or paid stays so whatever the place does later;
 *  anything else follows the place's payment. Pure. */
export function refundState(
  r: Pick<RefundFacts, "amount_cents" | "account_status" | "not_recovered_at" | "payee" | "payout">,
  nowMs: number = Date.now(),
): { state: RefundState; reason: string | null } | null {
  if (r.amount_cents <= 0) return null;
  if (r.payout?.status !== "sending" && r.payout?.status !== "posted") {
    if (r.account_status === "clearing") return { state: "clearing", reason: null };
    if (r.not_recovered_at) return { state: "not_recovered", reason: null };
    if (r.account_status !== "settled") return { state: "waiting", reason: null };
  }
  return payoutState(r.payee, r.payout, nowMs);
}

/** Whether the money has left Mesita: on its way, or paid. Pure. */
export function refundSent(r: Pick<RefundFacts, "payout">): boolean {
  return r.payout?.status === "sending" || r.payout?.status === "posted";
}

type RefundQuery = { livemode: boolean; consumerId?: string; refundId?: string; /** One ended account's (MESITA-8053). */ accountId?: string; limit?: number; offset?: number };

/** The refunds above zero, newest end first: a guest's own (`consumerId`), one
 *  (`refundId`), one ended account's (`accountId`), or every one for staff, at most 1000 a page. Throws on a
 *  failed read. */
export async function readRefunds(admin: SupabaseClient, q: RefundQuery): Promise<RefundFacts[]> {
  const { data, error } = await admin.rpc("commerce_refund_facts", {
    p_livemode: q.livemode,
    p_consumer_id: q.consumerId ?? null,
    p_refund_id: q.refundId ?? null,
    p_limit: q.limit ?? 500,
    p_offset: q.offset ?? 0,
    // Named only when asked: every other read sends the five it always sent.
    ...(q.accountId ? { p_commerce_account_id: q.accountId } : {}),
  });
  if (error) throw new Error(`commerce_refund_facts: ${error.message}`);
  return ((data ?? []) as RefundFacts[]).map((r) => ({ ...r, amount_cents: Number(r.amount_cents) }));
}

/** The Refund as its guest reads it: nothing of Stripe's, and no reason. */
type RefundTicket = {
  refund_id: string;
  place_id: string;
  amount_cents: number;
  currency: string;
  ticket_status: RefundState;
  /** When the place's account ended and the credit locked. */
  ended_at: string;
  /** Only while not_recovered. */
  not_recovered_at: string | null;
  place_paid_at: string | null;
  /** Only while clearing: a date is never said while waiting. */
  available_on: string | null;
  /** The last payment did not reach their bank account. */
  bounced: boolean;
  sent_at: string | null;
  paid_at: string | null;
};

/** A guest's refunds as tickets. While bank payouts are closed
 *  (`payoutsOpen` false) nobody can add a bank account, so none is asked for:
 *  the guest reads `ready`, and the app says Mesita keeps the money. Pure. */
export function refundTickets(rows: RefundFacts[], payoutsOpen: boolean, nowMs: number = Date.now()): RefundTicket[] {
  return rows.flatMap((r) => {
    const at = refundState(r, nowMs);
    if (!at) return [];
    const state = at.state === "needs_bank" && !payoutsOpen ? "ready" : at.state;
    const sent = refundSent(r) ? r.payout : null;
    return [{
      refund_id: r.refund_id,
      place_id: r.place_id,
      amount_cents: r.amount_cents,
      currency: r.currency.toUpperCase(),
      ticket_status: state,
      ended_at: r.ended_at,
      not_recovered_at: at.state === "not_recovered" ? r.not_recovered_at : null,
      place_paid_at: at.state === "waiting" || at.state === "not_recovered" ? null : r.place_paid_at,
      available_on: at.state === "clearing" ? r.available_on : null,
      bounced: state === "needs_bank" && r.payout?.status === "needs_bank",
      sent_at: sent?.created_at ?? null,
      paid_at: sent?.posted_at ?? null,
    }];
  });
}
