// Paying a person their referral commissions (MESITA-7132): the one function
// behind staff's Pay button (MESITA-7133). One press sends one payout with
// everything of theirs that can be paid in one currency.
//
// The amount is counted from the rows, never taken from a screen: first every
// commission about to be paid is read again at Stripe (a refund or a dispute
// that arrived a second ago is seen), then the database counts what the next
// payout is (referral_ledger, what is owed back taken off), and
// referral_payout_open counts it once more while it holds the rows. When the
// two counts differ it answers `changed` and this counts again. A count that
// is not what the admin confirmed pays nothing: they see the new amount first.
//
// Two presses at once, or a press after a lost answer, send one payout: the
// person's row is the lock, and a payout Stripe never confirmed is finished
// before anything new is opened. Everything else (the flag, the bank account,
// the balance, the send) is _shared/payouts/payout.ts's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { secretKeyFor, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { type PayoutDeps, payoutDeps, readPayee } from "../payouts/payee.ts";
import { cancelPayout, openPayout, PAYOUT_COLUMNS, type PayoutResult, type PayoutRow } from "../payouts/payout.ts";
import { COMMISSION_COLUMNS, type CommissionRow, logEvent } from "./commission-rules.ts";
import { refreshCommission } from "./commission.ts";
import { readPartner } from "./reads.ts";

export type CommissionPayoutDeps = PayoutDeps & {
  /** Stripe with the key that reads the buyers' charges, in the same mode as
   *  the payouts, or null when it is not set. */
  charges: StripeCall | null;
};

/** What a press runs on, read from the environment. */
export function commissionPayoutDeps(admin: SupabaseClient): CommissionPayoutDeps {
  const deps = payoutDeps(admin);
  const key = secretKeyFor(deps.livemode);
  return { ...deps, charges: key ? stripeClient(key) : null };
}

export type PayCommissionsRequest = {
  /** One press of Pay: the same id again answers the same payout. */
  request_id: string;
  /** The person being paid. */
  consumer_id: string;
  /** Lowercase. One payout is one currency. */
  currency: string;
  /** What the admin saw and confirmed. Never what is paid: the rows' sum is. */
  expected_cents: number;
  /** The admin's account id. */
  pressed_by: string;
};

/** The ledger's next payout for one person and currency. */
export type NextPayout = { pays: string[]; amount_cents: number; below_minimum: boolean };

async function nextPayout(admin: SupabaseClient, partnerId: string, livemode: boolean, currency: string): Promise<NextPayout | null> {
  const { data, error } = await admin.rpc("referral_ledger", { p_livemode: livemode, p_partner: partnerId });
  if (error) throw new Error(`referral_ledger: ${error.message}`);
  const row = ((data ?? []) as Array<NextPayout & { currency: string }>).find((r) => r.currency === currency);
  return row && row.pays.length > 0 && row.amount_cents > 0 ? row : null;
}

/** How many times a press counts again when the rows move under it. */
const COUNTS = 3;

/** One press of Pay for a person's commissions in one currency. The answer is
 *  openPayout's: the payout, with `joined` when an earlier press opened it;
 *  or a refusal code, openPayout's or one of
 *    nothing_ready   nothing can be paid, or what is owed back takes it all
 *    below_minimum   under payout_config.referral_min_usd_cents
 *    changed         not the amount the admin confirmed, or the commissions
 *                    kept moving: `amount_cents` is what it is now
 *  The door checks that a super admin pressed it. Throws when the database
 *  cannot be read or written. */
export async function payCommissions(deps: CommissionPayoutDeps, req: PayCommissionsRequest): Promise<PayoutResult> {
  const { admin, livemode } = deps;
  if (!(await flagOn(admin, "global_payouts"))) return { ok: false, code: "not_available" };
  if (!deps.charges) return { ok: false, code: "stripe_off" };
  const partner = await readPartner(admin, req.consumer_id);
  if (!partner) return { ok: false, code: "nothing_ready" };

  const press = (pays: string[], amount_cents: number, request_id = req.request_id) =>
    openPayout(deps, { ...req, request_id, kind: "referral", pays, amount_cents, opener: "referral_payout_open" });

  const payee = await readPayee(admin, req.consumer_id, livemode);
  if (payee) {
    const { data, error } = await admin.from("payouts").select(PAYOUT_COLUMNS)
      .eq("payee_id", payee.id).eq("kind", "referral").eq("currency", req.currency).order("created_at", { ascending: false });
    if (error) throw new Error(`payouts: ${error.message}`);
    const earlier = (data ?? []) as PayoutRow[];
    // This press again, or a payout Stripe never confirmed: that one is
    // answered or finished, and nothing new is opened.
    const mine = earlier.find((p) => p.request_id === req.request_id);
    const same = mine ?? earlier.find((p) => p.status === "sending" && !p.stripe_payout_id);
    if (same && !mine && same.amount_cents !== req.expected_cents) return { ok: false, code: "changed", amount_cents: same.amount_cents };
    if (same) return await press(same.pays, same.amount_cents, same.request_id);
    // One that failed still holds its commissions until it is canceled.
    for (const failed of earlier.filter((p) => p.status === "needs_bank" || p.status === "needs_staff")) {
      const canceled = await cancelPayout(deps, failed.id);
      if (!canceled.ok) return canceled;
    }
  }

  let counted = 0;
  for (let n = 0; n < COUNTS; n++) {
    const before = await nextPayout(admin, partner.id, livemode, req.currency);
    if (!before) return { ok: false, code: "nothing_ready" };
    if (n === 0 && !(await reread(deps, deps.charges, before.pays))) return { ok: false, code: "stripe" };
    const next = n === 0 ? await nextPayout(admin, partner.id, livemode, req.currency) : before;
    if (!next) return { ok: false, code: "nothing_ready" };
    if (next.below_minimum) return { ok: false, code: "below_minimum" };
    counted = next.amount_cents;
    if (counted !== req.expected_cents) return { ok: false, code: "changed", amount_cents: counted };
    const answer = await press(next.pays, next.amount_cents);
    if (answer.ok || answer.code !== "changed") return answer;
  }
  return { ok: false, code: "changed", amount_cents: counted };
}

/** Reads the charges of the commissions about to be paid again at Stripe.
 *  False when Stripe could not say: nothing is paid on an old answer. */
async function reread(deps: PayoutDeps, charges: StripeCall, ids: string[]): Promise<boolean> {
  const { data, error } = await deps.admin.from("partner_commissions").select(COMMISSION_COLUMNS).in("id", ids);
  if (error) throw new Error(`partner_commissions read: ${error.message}`);
  for (const row of (data ?? []) as CommissionRow[]) {
    try {
      await refreshCommission(deps.admin, charges, row);
    } catch (err) {
      logEvent("pay_reread_failed", { commission_id: row.id, error: errorMessage(err) }, "error");
      return false;
    }
  }
  return true;
}
