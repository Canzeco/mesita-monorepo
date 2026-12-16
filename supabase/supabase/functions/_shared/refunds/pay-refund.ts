// Paying one guest their Refund (MESITA-7131): the one function behind staff's
// Pay button (MESITA-7133). One press sends one payout, for the refund's whole
// amount, to the guest's bank account.
//
// The amount, the currency and the guest come from the refund's row, never
// from a screen. The place's money must be in Mesita's hands: its account is
// `settled`, which Stripe's word or a transfer staff saw makes it
// (docs/credit-lines/pay-the-debt.md). Both are read here to answer early, and
// decided by refund_payout_open while it holds the rows, so a dispute of the
// place or a change of the amount that lands in between pays nothing.
//
// Two presses at once, or a press after a lost answer, send one payout: the
// guest's row is the lock, and a payout Stripe never confirmed is finished
// before anything new is opened. When the place's payment went back meanwhile
// even that one waits: it may never have left, and Mesita would be paying from
// money it no longer has. Everything else (the flag, the bank account, the
// balance, the send) is _shared/payouts/payout.ts's.

import { flagOn } from "../core/flags.ts";
import { runInBackground } from "../core/background.ts";
import type { PayoutDeps } from "../payouts/payee.ts";
import { openPayout, type PayoutResult } from "../payouts/payout.ts";
import { sendRefundNotices } from "./refund-notices.ts";
import { readRefunds } from "./refund.ts";

export type PayRefundRequest = {
  /** One press of Pay: the same id again answers the same payout. */
  request_id: string;
  refund_id: string;
  /** What the admin saw and confirmed. Never what is paid: the row's amount is. */
  expected_cents: number;
  /** The admin's account id. */
  pressed_by: string;
};

/** One press of Pay for one refund. The answer is openPayout's: the payout,
 *  with `joined` when an earlier press opened it; or a refusal code,
 *  openPayout's or one of
 *    gone           no such refund in this mode, nothing left of it, or nobody
 *                   to pay (the sender of an unclaimed gift is gone)
 *    not_settled    the place's money is not in Mesita's hands
 *    changed        the refund is not the amount the admin confirmed, or moved
 *                   under the press: `amount_cents` is what it is now
 *  The door checks that a super admin pressed it. Throws when the database
 *  cannot be read or written. */
export async function payRefund(deps: PayoutDeps, req: PayRefundRequest): Promise<PayoutResult> {
  if (!(await flagOn(deps.admin, "global_payouts"))) return { ok: false, code: "not_available" };
  const [refund] = await readRefunds(deps.admin, { livemode: deps.livemode, refundId: req.refund_id });
  if (!refund?.consumer_id) return { ok: false, code: "gone" };
  // Paid stays paid, whatever the place does later.
  if (refund.payout?.status === "posted") return { ok: false, code: "already_paid", payout: refund.payout };
  if (refund.account_status !== "settled") return { ok: false, code: "not_settled" };

  if (refund.amount_cents !== req.expected_cents) return { ok: false, code: "changed", amount_cents: refund.amount_cents };

  const answer = await openPayout(deps, {
    request_id: req.request_id,
    consumer_id: refund.consumer_id,
    kind: "refund",
    pays: [refund.refund_id],
    amount_cents: refund.amount_cents,
    currency: refund.currency,
    pressed_by: req.pressed_by,
    opener: "refund_payout_open",
  });
  if (!answer.ok && answer.code === "changed") {
    const [now] = await readRefunds(deps.admin, { livemode: deps.livemode, refundId: req.refund_id });
    return now ? { ...answer, amount_cents: now.amount_cents } : { ok: false, code: "gone" };
  }
  if (answer.payout && answer.payout.status !== "sending") runInBackground(sendRefundNotices(deps.admin, { key: answer.payout.id }));
  return answer;
}
