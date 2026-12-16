// What a referrer is owed and where it stands (MESITA-7132). The database
// says where each commission stands and what the next payout is
// (partner_commission_standing, referral_ledger); this module adds the
// person's bank account and their payouts, and gives every screen one set of
// words and sums. Nothing here writes.
//
//   clearing     the purchase is not final, or Stripe has not made the
//                buyer's money available yet
//   needs_bank   can be paid, and Stripe has no bank account for the person
//   ready        can be paid
//   on_its_way   in a payout Stripe is sending
//   paid         in a payout that reached the bank
//   on_hold      the buyer disputes the charge
//   problem      its payout failed for a reason only staff can fix
//   void         nothing of it is left
//
// Everything is read in one Stripe mode: the commission's, the payout's and
// the bank account's are the same one.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAllPages } from "../admin/people.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import type { PayeeRow } from "../payouts/payee.ts";
import { type PayoutRow, payoutState } from "../payouts/payout.ts";

export type CommissionState = "clearing" | "needs_bank" | "ready" | "on_its_way" | "paid" | "on_hold" | "problem" | "void";

/** One person's commissions in one currency, in minor units. The first seven
 *  are by state: the ones not sent yet add up what the person keeps of each
 *  commission; on_its_way, paid and the sent part of problem are what their
 *  payouts send. */
export type CommissionTotals = {
  currency: string;
  clearing_cents: number;
  on_hold_cents: number;
  needs_bank_cents: number;
  ready_cents: number;
  problem_cents: number;
  on_its_way_cents: number;
  paid_cents: number;
  /** Paid for a purchase that was refunded or disputed later: it comes off
   *  the next payout. */
  owed_back_cents: number;
  /** What the next payout sends: what can be paid less what is owed back. */
  next_payout_cents: number;
  /** The next payout is under the least a payout may send. */
  below_minimum: boolean;
};

/** A payout as the person and staff read it. */
export type ReferralPayout = {
  id: string;
  created_at: string;
  amount_cents: number;
  currency: string;
  state: "on_its_way" | "paid" | "needs_bank" | "problem";
  paid_at: string | null;
};

export type CommissionStanding = { state: CommissionState; kept_cents: number; paid_at: string | null };

/** Everything one read of the ledger answers, by partner. */
export type ReferralBook = {
  /** By commission id. */
  commissions: Map<string, CommissionStanding>;
  totals: Map<string, CommissionTotals[]>;
  /** Payouts that were sent or failed, newest first; a canceled one sent nothing. */
  payouts: Map<string, ReferralPayout[]>;
  /** Partners Stripe can pay now. */
  bankReady: Set<string>;
  /** Partners who added a bank account, whether or not Stripe can pay it. */
  bankAdded: Set<string>;
};

export type Standing = {
  commission_id: string;
  partner_id: string;
  currency: string;
  kept_cents: number;
  payout_id: string | null;
  /** When Stripe's money and Mesita's wait are over. Null: no date yet. */
  payable_at: string | null;
  standing: "void" | "on_hold" | "clearing" | "payable" | "in_payout";
};
export type LedgerRow = { partner_id: string; currency: string; payable_cents: number; debt_cents: number; amount_cents: number; below_minimum: boolean };
type Payee = Pick<PayeeRow, "id" | "consumer_id" | "ready" | "stripe_payout_method_id" | "bank_changed_at">;
type Payout = Pick<
  PayoutRow,
  "id" | "payee_id" | "amount_cents" | "currency" | "status" | "failure_code" | "stripe_payout_id" | "stripe_payout_method_id" | "created_at" | "posted_at"
>;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Folds the reads into the book. Pure. */
export function foldBook(
  partners: ReadonlyArray<{ id: string; consumer_id: string | null }>,
  rows: Standing[],
  ledger: LedgerRow[],
  payees: Payee[],
  payouts: Payout[],
  nowMs: number,
): ReferralBook {
  const payeeOf = new Map(payees.map((p) => [p.consumer_id, p]));
  const payoutOf = new Map(payouts.map((p) => [p.id, p]));
  const rowsOf = Map.groupBy(rows, (r) => r.partner_id);
  const ledgerOf = Map.groupBy(ledger, (l) => l.partner_id);
  const payoutsOf = Map.groupBy(payouts, (p) => p.payee_id);
  const book: ReferralBook = { commissions: new Map(), totals: new Map(), payouts: new Map(), bankReady: new Set(), bankAdded: new Set() };

  for (const partner of partners) {
    const payee = (partner.consumer_id ? payeeOf.get(partner.consumer_id) : null) ?? null;
    if (payee?.ready) book.bankReady.add(partner.id);
    if (payee?.stripe_payout_method_id) book.bankAdded.add(partner.id);

    const by = new Map<string, CommissionTotals>();
    const totals = (currency: string): CommissionTotals => {
      const t = by.get(currency) ?? {
        currency,
        clearing_cents: 0,
        on_hold_cents: 0,
        needs_bank_cents: 0,
        ready_cents: 0,
        problem_cents: 0,
        on_its_way_cents: 0,
        paid_cents: 0,
        owed_back_cents: 0,
        next_payout_cents: 0,
        below_minimum: false,
      };
      by.set(currency, t);
      return t;
    };

    for (const r of rowsOf.get(partner.id) ?? []) {
      const payout = r.payout_id ? payoutOf.get(r.payout_id) ?? null : null;
      const state: CommissionState = r.standing === "payable" || r.standing === "in_payout" ? payoutState(payee, payout, nowMs).state : r.standing;
      book.commissions.set(r.commission_id, { state, kept_cents: r.kept_cents, paid_at: state === "paid" ? payout?.posted_at ?? null : null });
      // What was sent is counted below, from the payouts.
      if (r.standing !== "in_payout" && state !== "void" && state !== "paid" && state !== "on_its_way") totals(r.currency)[`${state}_cents`] += r.kept_cents;
    }

    const mine = ((payee ? payoutsOf.get(payee.id) : null) ?? [])
      .filter((p) => p.status !== "canceled")
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    book.payouts.set(
      partner.id,
      mine.map((p): ReferralPayout => {
        const state = payoutState(payee, p, nowMs).state;
        const sent = p.status === "sending" || p.status === "posted";
        if (sent && (state === "on_its_way" || state === "paid" || state === "problem")) totals(p.currency)[`${state}_cents`] += p.amount_cents;
        return {
          id: p.id,
          created_at: p.created_at,
          amount_cents: p.amount_cents,
          currency: p.currency,
          // A failed one whose bank account was replaced since: it can be sent again.
          state: state === "ready" ? "problem" : state,
          paid_at: p.posted_at,
        };
      }),
    );

    for (const l of ledgerOf.get(partner.id) ?? []) {
      Object.assign(totals(l.currency), {
        owed_back_cents: Math.max(0, l.debt_cents),
        next_payout_cents: l.amount_cents,
        below_minimum: l.below_minimum,
      });
    }
    book.totals.set(partner.id, [...by.values()].sort((a, b) => a.currency.localeCompare(b.currency)));
  }
  return book;
}

/** The book of these partners in one Stripe mode. One partner is read alone;
 *  several, with everyone's rows. Throws on a failed read. */
export async function readReferralBook(
  admin: SupabaseClient,
  partners: ReadonlyArray<{ id: string; consumer_id: string | null }>,
  livemode: boolean,
  nowMs: number = Date.now(),
): Promise<ReferralBook> {
  const r = await readReferralRows(admin, partners, livemode);
  return foldBook(partners, r.standings, r.ledger, r.payees, r.payouts, nowMs);
}

/** What the book is folded from, for Admin's Payouts, which pays from it. */
export type ReferralRows = { standings: Standing[]; ledger: LedgerRow[]; payees: Payee[]; payouts: Payout[] };
export async function readReferralRows(
  admin: SupabaseClient,
  partners: ReadonlyArray<{ id: string; consumer_id: string | null }>,
  livemode: boolean,
): Promise<ReferralRows> {
  if (partners.length === 0) return { standings: [], ledger: [], payees: [], payouts: [] };
  const args = { p_livemode: livemode, p_partner: partners.length === 1 ? partners[0].id : null };
  const consumers = partners.map((p) => p.consumer_id).filter((id): id is string => !!id);
  const payeesOf = async (): Promise<Payee[]> => {
    const out: Payee[] = [];
    for (const chunk of chunked(consumers, ID_CHUNK)) {
      const { data, error } = await admin.from("payees").select("id, consumer_id, ready, stripe_payout_method_id, bank_changed_at").eq("livemode", livemode).in("consumer_id", chunk);
      if (error) throw new Error(`payees: ${error.message}`);
      out.push(...((data ?? []) as Payee[]));
    }
    return out;
  };
  const payoutsOf = async (payees: Payee[]): Promise<Payout[]> => {
    const out: Payout[] = [];
    for (const chunk of chunked(payees.map((p) => p.id), ID_CHUNK)) {
      out.push(
        ...(await readAllPages<Payout>((from, to) =>
          admin.from("payouts")
            .select("id, payee_id, amount_cents, currency, status, failure_code, stripe_payout_id, stripe_payout_method_id, created_at, posted_at")
            .eq("kind", "referral").eq("livemode", livemode).in("payee_id", chunk)
            .order("created_at", { ascending: false }).order("id").range(from, to) as unknown as Page<Payout>
        )),
      );
    }
    return out;
  };
  const [standings, ledger, payees] = await Promise.all([
    readAllPages<Standing>((from, to) => admin.rpc("partner_commission_standing", args).order("commission_id").range(from, to) as unknown as Page<Standing>),
    readAllPages<LedgerRow>((from, to) =>
      admin.rpc("referral_ledger", args).order("partner_id").order("currency").range(from, to) as unknown as Page<LedgerRow>
    ),
    payeesOf(),
  ]);
  return { standings, ledger, payees, payouts: await payoutsOf(payees) };
}
