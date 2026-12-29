// MONITOR LISTS (MESITA-4538, Pato: "SIMPLE LISTS … the lists have ids and
// those ids redirect to other tickets across the Monitor subpages").
// Shared by business-place-monitor-list, business-place-customers-list and
// business-place-payouts-get: request parsing, masking, and the payouts read.
// Every name a place sees passes maskGuest; the email never leaves the server.

import { maskGuest } from "../wallet/mask-guest.ts";
import { fromStripeAmount } from "../wallet/money.ts";
import { voucherKindOf } from "../wallet/money-state.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { StripeError } from "../integrations/stripe/stripe.ts";
import { type CurrencyTotal, currenciesOf, currencyCode, totalsByCurrency } from "./monitor-analytics.ts";

export const MONITOR_KINDS = ["visits", "vouchers", "gifts", "payments", "credits"] as const;
export type MonitorKind = (typeof MONITOR_KINDS)[number];

/** A per-place guest key: md5 hex (place_customer_key). */
export function isCustomerKey(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{32}$/.test(v);
}

type RawRow = Record<string, unknown> & {
  guest_name?: string | null;
  guest_email?: string | null;
  other_name?: string | null;
  other_email?: string | null;
  customer?: string | null;
  other_customer?: string | null;
};

/** One list row as the page receives it: names masked, emails dropped. */
export function maskMonitorRow(row: RawRow): Record<string, unknown> {
  const { guest_name, guest_email, other_name, other_email, ...rest } = row;
  return {
    ...rest,
    guest: row.customer ? maskGuest(guest_name, guest_email) : null,
    other: row.other_customer ? maskGuest(other_name, other_email) : null,
  };
}

// ── The currency (MESITA-5850) ────────────────────────────────────────────
// Pato: "every amount carries its currency, and it is the right one". The
// list reads say it, so no screen guesses one: the page says the place's, for
// its totals, and every row says its own.

/** The currency a place's amounts are in: places.currency, upper case. The
 *  column is NOT NULL (default MXN) and the door has already found the place. */
export function placeCurrency(place: { currency?: string | null } | null | undefined): string {
  return String(place?.currency || "MXN").toUpperCase();
}

/** Pure: every row with its currency beside the payload, upper case. A row
 *  whose payload carries one (a voucher, a payment, a credit, a gift) keeps
 *  its own; a row without (a visit: a bill has no currency column) takes the
 *  place's. The payload stays as the list read it. */
export function withRowCurrency<R extends { payload?: unknown }>(rows: R[], place: string): Array<R & { currency: string }> {
  return rows.map((row) => {
    const own = (row.payload as Record<string, unknown> | null | undefined)?.currency;
    return { ...row, currency: typeof own === "string" && own.trim() ? own.trim().toUpperCase() : place };
  });
}

// ── A voucher's money breakdown (MESITA-5585, Genesis D3) ─────────────────
// Pato: "Mesita's 5% fee and the split are clear and graphic in the voucher
// ticket in Monitor". The fee on a voucher is 0% (MESITA-6647), so a new row
// shows none. Every number is read from the purchase row and its
// bonus entry; nothing is computed from a rate. Mesita's share is the stored
// application_fee_cents and the place's share is what is left of the amount
// paid, so the two always add up to it.

/** The purchase columns the breakdown reads. */
export type VoucherMoneyRow = {
  id: string;
  amount_cents: number;
  bonus_cents: number;
  application_fee_cents: number;
  pay_source: string | null;
  pay_with: string | null;
  /** MESITA-8051: Stripe's id for the payment, in the place's own Stripe account. */
  stripe_payment_intent_id?: string | null;
  /** MESITA-8110: a Quick Checkout voucher has no guest until it is taken. */
  paid_by?: string | null;
  claimed_at?: string | null;
};

export type VoucherBreakdown = {
  /** What the guest paid: the voucher's price. */
  paid_cents: number;
  /** Null on a purchase stored before fees were recorded. */
  place_share_cents: number | null;
  mesita_share_cents: number | null;
  /** Spendable at once: the price, as credit. */
  credits_now_cents: number;
  bonus_cents: number;
  /** When the bonus lands; null with no bonus. */
  bonus_available_at: string | null;
  /** The face value drawn from the place's credit line: price plus bonus. */
  credit_line_cents: number;
  /** card | express | apple_pay | google_pay. */
  payment_method: string;
  /** MESITA-8051: Stripe's reference of the payment; null when none is stored. */
  payment_ref: string | null;
};

/** Pure: one purchase's breakdown. A stored fee of 0 answers null shares,
 *  not place 100% / Mesita 0: the column cannot tell a purchase stored before
 *  fees were recorded from one sold at a 0 rate (`fee_bps` and `fee_min_bps`
 *  may be 0; no such purchase exists today). The ticket modal draws no money
 *  bar for it (MESITA-5606). */
export function voucherBreakdown(p: VoucherMoneyRow, bonusAvailableAt: string | null): VoucherBreakdown {
  const paid = Number(p.amount_cents);
  const bonus = Number(p.bonus_cents ?? 0);
  const fee = Number(p.application_fee_cents ?? 0);
  const feeRecorded = fee > 0 && fee <= paid;
  return {
    paid_cents: paid,
    place_share_cents: feeRecorded ? paid - fee : null,
    mesita_share_cents: feeRecorded ? fee : null,
    credits_now_cents: paid,
    bonus_cents: bonus,
    bonus_available_at: bonus > 0 ? bonusAvailableAt : null,
    credit_line_cents: paid + bonus,
    payment_method: p.pay_with ?? p.pay_source ?? "card",
    payment_ref: p.stripe_payment_intent_id ?? null,
  };
}

/** Pure: the Vouchers rows with each breakdown added to its payload. The
 *  keys the list already reads stay as they are. `bonusAt` is each
 *  purchase's bonus entries' available_at; the latest one is when the bonus
 *  lands, as ticket_voucher_status reads it. */
export function withVoucherBreakdown<R extends { id?: unknown; payload?: unknown }>(
  rows: R[],
  purchases: VoucherMoneyRow[],
  bonusAt: Array<{ purchase_id: string | null; available_at: string }>,
): R[] {
  const byId = new Map(purchases.map((p) => [p.id, p]));
  const landsAt = new Map<string, string>();
  for (const e of bonusAt) {
    if (!e.purchase_id) continue;
    const seen = landsAt.get(e.purchase_id);
    if (!seen || Date.parse(e.available_at) > Date.parse(seen)) landsAt.set(e.purchase_id, e.available_at);
  }
  return rows.map((row) => {
    const p = byId.get(String(row.id));
    if (!p) return row;
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    return { ...row, payload: { ...payload, ...voucherBreakdown(p, landsAt.get(p.id) ?? null) } };
  });
}

/** Pure (MESITA-8051): the Visits rows with Stripe's reference of each paid
 *  card part, `payment_refs`, oldest first. A visit paid with no card goes
 *  out as the list read it, without the key. */
export function withVisitRefs<R extends { id?: unknown; payload?: unknown }>(
  rows: R[],
  parts: Array<{ bill_id: string | null; stripe_payment_intent_id: string | null }>,
): R[] {
  const refs = new Map<string, string[]>();
  for (const p of parts) {
    if (!p.bill_id || !p.stripe_payment_intent_id) continue;
    const list = refs.get(p.bill_id) ?? [];
    if (!list.includes(p.stripe_payment_intent_id)) list.push(p.stripe_payment_intent_id);
    refs.set(p.bill_id, list);
  }
  return rows.map((row) => {
    const mine = refs.get(String(row.id));
    if (!mine) return row;
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    return { ...row, payload: { ...payload, payment_refs: mine } };
  });
}

/** Pure (MESITA-7726): the Vouchers rows with each one's kind beside its key,
 *  `voucher_kind`: standard | special | bid (voucherKindOf, the one test).
 *  Added only for a client that asked for Special while the gate is on, so
 *  every other caller reads the rows as they were. */
export function withVoucherKind<R extends { payload?: unknown }>(rows: R[]): R[] {
  return rows.map((row) => {
    const payload = (row.payload ?? {}) as Record<string, unknown>;
    return { ...row, payload: { ...payload, voucher_kind: voucherKindOf(typeof payload.voucher === "string" ? payload.voucher : null) } };
  });
}

// ── Payouts ───────────────────────────────────────────────────────────────

export type Payout = {
  id: string;
  amount_cents: number;
  currency: string;
  status: string;
  arrival_date: string | null;
  created: string | null;
  bank: string | null;
  failure_message: string | null;
};

export type PayoutsAnswer =
  | { state: "ok"; payouts: Payout[]; next: string | null }
  | { state: "no_account" }
  | { state: "stripe_error" };

function iso(sec: unknown): string | null {
  return typeof sec === "number" ? new Date(sec * 1000).toISOString() : null;
}

/** "STRIPE TEST BANK ••7897" from an expanded bank account or card. */
export function payoutBank(destination: unknown): string | null {
  if (!destination || typeof destination !== "object") return null;
  const d = destination as Record<string, unknown>;
  const last4 = typeof d.last4 === "string" ? d.last4 : null;
  const name = typeof d.bank_name === "string" ? d.bank_name : typeof d.brand === "string" ? d.brand : null;
  if (!name && !last4) return null;
  return [name, last4 ? `••${last4}` : null].filter(Boolean).join(" ");
}

/** Ten payouts on the place's connected account, newest first. A Stripe
 *  failure is an answer, never a 500: the payments list still shows. */
export async function readPayouts(
  stripe: StripeCall,
  account: string | null,
  startingAfter: string | null,
  /** MESITA-6754: only payouts created at or after this instant. */
  since: Date | null = null,
): Promise<PayoutsAnswer> {
  if (!account) return { state: "no_account" };
  try {
    const list = await stripe(
      "GET",
      "payouts",
      {
        limit: 10,
        expand: ["data.destination"],
        ...(startingAfter ? { starting_after: startingAfter } : {}),
        ...(since ? { "created[gte]": Math.floor(since.getTime() / 1000) } : {}),
      },
      { stripeAccount: account },
    );
    const data = Array.isArray(list.data) ? (list.data as Array<Record<string, unknown>>) : [];
    const payouts = data.map((p) => ({
      id: String(p.id),
      // Stripe answers whole units for a zero-decimal currency; the card reads hundredths.
      amount_cents: fromStripeAmount(Number(p.amount ?? 0), String(p.currency ?? "mxn")),
      currency: String(p.currency ?? "mxn"),
      status: String(p.status ?? ""),
      arrival_date: iso(p.arrival_date),
      created: iso(p.created),
      bank: payoutBank(p.destination),
      failure_message: typeof p.failure_message === "string" ? p.failure_message : null,
    }));
    const next = list.has_more === true && payouts.length ? payouts[payouts.length - 1].id : null;
    return { state: "ok", payouts, next };
  } catch (err) {
    if (err instanceof StripeError) {
      console.error(`[payouts] account=${account} stripe_error=${err.message}`);
      return { state: "stripe_error" };
    }
    throw err;
  }
}

// ── Payouts analytics (MESITA-5368) ───────────────────────────────────────
// Pato: "do the same grid for Customers, Gifts and Payouts". Read live from
// Stripe on the first load: the connected account's balance and every payout,
// synthesized here, never stored (Rules §2). Any Stripe failure drops the
// card (null); the payouts list still answers on its own.

//
// MESITA-5868: every amount names its currency, Stripe's own. The balance
// answers one line per currency it holds (not only MXN) and the payout totals
// sum per payout currency, so a US account reads US$ and a payout in another
// currency never adds into the MXN total. The place's currency is no input.

export type PayoutsAnalytics = {
  available: CurrencyTotal[];
  pending: CurrencyTotal[];
  in_transit: CurrencyTotal[];
  paid: CurrencyTotal[];
  payouts: number;
  /** Every payout Stripe lists, any status: the Payouts table's whole count
   *  (MESITA-6549); `payouts` counts the paid ones only. */
  listed: number;
  paid7d: CurrencyTotal[];
  paid30d: CurrencyTotal[];
  failed: number;
};

type RawPayout = { amount: number; currency: string | null; status: string; arrival_date: number | null };
type BalanceEntry = { amount?: number; currency?: string };

const DAY_S = 86_400;

/** Pure: the grid's numbers from the balance and every payout. Stripe lists
 *  one balance entry per currency; every total is one line per currency the
 *  account knows (the balance's, then any other its payouts are in). */
export function synthesizePayouts(
  balance: { available?: BalanceEntry[]; pending?: BalanceEntry[] },
  payouts: RawPayout[],
  nowSec: number,
): PayoutsAnalytics {
  // Stripe answers a zero-decimal currency in whole units (¥1,000 is 1000);
  // every amount Mesita shows is in hundredths (MESITA-3923), so it is
  // converted here, at the boundary (MESITA-5889), or yen read 100 times small.
  const entries = (xs?: BalanceEntry[]) => (xs ?? []).map((x) => ({ currency: currencyCode(x.currency), cents: fromStripeAmount(Number(x.amount ?? 0), x.currency) }));
  const money = (xs: RawPayout[]) => xs.map((p) => ({ currency: currencyCode(p.currency), cents: fromStripeAmount(p.amount, p.currency) }));
  const available = entries(balance.available);
  const pending = entries(balance.pending);
  const known = currenciesOf(available, pending, money(payouts));
  const sum = (xs: Array<{ currency: string | null; cents: number }>) => totalsByCurrency(xs, known);
  const paid = payouts.filter((p) => p.status === "paid");
  const paidSince = (days: number) => sum(money(paid.filter((p) => (p.arrival_date ?? 0) >= nowSec - days * DAY_S)));
  return {
    available: sum(available),
    pending: sum(pending),
    in_transit: sum(money(payouts.filter((p) => p.status === "in_transit" || p.status === "pending"))),
    paid: sum(money(paid)),
    payouts: paid.length,
    listed: payouts.length,
    paid7d: paidSince(7),
    paid30d: paidSince(30),
    failed: payouts.filter((p) => p.status === "failed").length,
  };
}

/** The numbers over every account in `accounts` (MESITA-7160). One Stripe does
 *  not answer for is left out, as it is from the list; none answering is null. */
export async function readPayoutsAnalytics(stripe: StripeCall, accounts: string[], since: Date | null = null): Promise<PayoutsAnalytics | null> {
  const read = (await Promise.all(accounts.map((account) => readPayoutMoney(stripe, account, since)))).filter((r) => r !== null);
  if (!read.length) return null;
  return synthesizePayouts(
    { available: read.flatMap((r) => r.balance.available ?? []), pending: read.flatMap((r) => r.balance.pending ?? []) },
    read.flatMap((r) => r.payouts),
    Math.floor(Date.now() / 1000),
  );
}

/** One account's balance and every payout of the period; null on a Stripe failure. */
async function readPayoutMoney(
  stripe: StripeCall,
  account: string,
  since: Date | null,
): Promise<{ balance: { available?: BalanceEntry[]; pending?: BalanceEntry[] }; payouts: RawPayout[] } | null> {
  try {
    // The balance is always now; the payouts follow the period (MESITA-6754).
    const balance = await stripe("GET", "balance", undefined, { stripeAccount: account });
    const all: RawPayout[] = [];
    const created = since ? { "created[gte]": Math.floor(since.getTime() / 1000) } : {};
    for (let after: string | null = null; ; ) {
      const list = await stripe("GET", "payouts", { limit: 100, ...created, ...(after ? { starting_after: after } : {}) }, { stripeAccount: account });
      const data = Array.isArray(list.data) ? (list.data as Array<Record<string, unknown>>) : [];
      for (const p of data) {
        all.push({
          amount: Number(p.amount ?? 0),
          currency: typeof p.currency === "string" ? p.currency : null,
          status: String(p.status ?? ""),
          arrival_date: typeof p.arrival_date === "number" ? p.arrival_date : null,
        });
      }
      if (list.has_more !== true || !data.length) break;
      after = String(data[data.length - 1].id);
    }
    return { balance: balance as { available?: BalanceEntry[]; pending?: BalanceEntry[] }, payouts: all };
  } catch (err) {
    if (err instanceof StripeError) {
      console.error(`[payouts] analytics account=${account} stripe_error=${err.message}`);
      return null;
    }
    throw err;
  }
}
