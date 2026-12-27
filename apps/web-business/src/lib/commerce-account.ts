// A place's last Merchant account as the server sends it (MESITA-7124):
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

/** On the Payments page's read: also whether this person may end it, or pay
 *  what it owes. Null while there is nothing to show (the flag off at an open
 *  account). */
/** One guest's refund as the place reads it (MESITA-8053): a first name and
 *  an initial, never more. `with_mesita`: the place paid and Mesita has not
 *  sent it yet, whatever the reason. */
export type PlaceRefund = { id: string; guest: string | null; amount_cents: number; currency: string; status: "waiting" | "not_recovered" | "with_mesita" | "on_its_way" | "paid" };
const REFUND_STATES: readonly string[] = ["waiting", "not_recovered", "with_mesita", "on_its_way", "paid"];

/** `refunds`: the owner's alone, once the account ended; null otherwise. */
export type PlaceCommerce = CommerceAccount & { can_terminate: boolean; can_pay: boolean; debt: CommerceDebt | null; refunds: { rows: PlaceRefund[]; more: boolean } | null };

/** The refunds the page can draw: a row with a state this build does not
 *  know is left out instead of drawn wrong. */
function readRefunds(raw: unknown): PlaceCommerce["refunds"] {
  const r = raw as { rows?: unknown; more?: unknown } | null | undefined;
  if (!r || !Array.isArray(r.rows)) return null;
  const rows = (r.rows as Partial<PlaceRefund>[]).filter(
    (x): x is PlaceRefund => !!x && typeof x.id === "string" && typeof x.amount_cents === "number" && typeof x.currency === "string" && REFUND_STATES.includes(String(x.status)),
  );
  return { rows: rows.map((x) => ({ ...x, guest: typeof x.guest === "string" ? x.guest : null })), more: r.more === true };
}

export function readPlaceCommerce(raw: unknown): PlaceCommerce | null {
  const r = raw as Partial<PlaceCommerce> | null | undefined;
  if (!r || typeof r !== "object" || typeof r.commerce_account_id !== "string" || typeof r.status !== "string") return null;
  return { ...(r as PlaceCommerce), can_terminate: r.can_terminate === true, can_pay: r.can_pay === true, debt: r.debt ?? null, refunds: readRefunds(r.refunds) };
}

/** What the Terminate page offers this person (MESITA-7230): the button, or
 *  why there is none. `closed` is the flag off: the server sends nothing about
 *  an open account then. Nothing signed and nothing held is no account; with
 *  the flag on, anyone but the owner is sent to the owner. */
export function terminateState(p: { signed: boolean; held_cents: number; commerce: PlaceCommerce | null }): "can" | "owner" | "none" | "closed" {
  if (p.commerce?.can_terminate) return "can";
  if (!p.signed && p.held_cents === 0) return "none";
  return p.commerce ? "owner" : "closed";
}
