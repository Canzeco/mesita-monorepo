// A place's last Commerce account as the server sends it (MESITA-7124):
// business-payments-get's `commerce` and business-commerce-terminate. Once it
// ended, `debt` is how what it owes is paid (MESITA-7128).

export type CommerceAccount = {
  commerce_account_id: string;
  number: number;
  status: "open" | "payment_due" | "in_collection" | "clearing" | "settled";
  currency: string;
  /** What it owes, or would owe if it ended now. */
  owed_cents: number;
  guests: number;
  gifts: number;
  bids: number;
  /** The money in flight an end waits for, or null. */
  in_flight: string | null;
  terminated_at: string | null;
  settled_at: string | null;
};

/** The debt of an ended account: what a card payment of it totals now, why
 *  there is none, and the payment that stands. */
export type CommerceDebt = {
  quote: { fee_cents: number; late_cents: number; total_cents: number } | null;
  blocked: string | null;
  payment: {
    paid_by: "owner" | "guarantor" | "transfer";
    status: "clearing" | "settled" | "needs_review" | "refunded" | "disputed";
    total_cents: number;
    /** The day Stripe says the money arrives: a UTC day. */
    available_on: string | null;
    paid_at: string | null;
  } | null;
};

/** On the Commerce page's read: also whether this person may end it, or pay
 *  what it owes. Null while there is nothing to show (the flag off at an open
 *  account). */
export type PlaceCommerce = CommerceAccount & { can_terminate: boolean; can_pay: boolean; debt: CommerceDebt | null };

export function readPlaceCommerce(raw: unknown): PlaceCommerce | null {
  const r = raw as Partial<PlaceCommerce> | null | undefined;
  if (!r || typeof r !== "object" || typeof r.commerce_account_id !== "string" || typeof r.status !== "string") return null;
  return { ...(r as PlaceCommerce), can_terminate: r.can_terminate === true, can_pay: r.can_pay === true, debt: r.debt ?? null };
}

/** What Commerce › Terminate offers this person (MESITA-7230): the button, or
 *  why there is none. `closed` is the flag off: the server sends nothing about
 *  an open account then. Nothing signed and nothing held is no account; with
 *  the flag on, anyone but the owner is sent to the owner. */
export function terminateState(p: { signed: boolean; held_cents: number; commerce: PlaceCommerce | null }): "can" | "owner" | "none" | "closed" {
  if (p.commerce?.can_terminate) return "can";
  if (!p.signed && p.held_cents === 0) return "none";
  return p.commerce ? "owner" : "closed";
}
