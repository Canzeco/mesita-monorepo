// WHAT IS TRUE ABOUT A PAYMENT (MESITA-7728). A guest who was mid-purchase
// (the app closed, the answer was lost, or Payments was switched off under
// them) is told one of four things, and the SERVER says which
// (consumer-voucher-purchase-get with `check: true`, a read that writes
// nothing). The phone never works it out from a switch it remembers.
//
//   confirmed    charged, and the credits are on the card
//   charged      charged; the credits are being added
//   not_charged  no money was taken
//   unknown      nobody can say yet: "Mesita is checking"
//
// This file is the guard: it turns any answer (a full one, an older server's,
// a broken one, none at all) into one of the four, and says which buttons the
// screen may draw. A pay button is drawn only for not_charged, and only when
// the server said so. Pure: no clock, no network, no store.

export type PayTruth = "confirmed" | "charged" | "not_charged" | "unknown";

export type PayCheck = {
  truth: PayTruth;
  /** The purchase waits on the guest's bank or wallet: its own request id,
   *  sent again, finishes it. Only ever with not_charged. */
  canFinish: boolean;
  /** A new purchase may start (the server read Payments now). Only ever with
   *  not_charged, and never beside canFinish. */
  canBuyAgain: boolean;
};

/** No answer, a failed read, or one that makes no sense. */
export const PAY_UNKNOWN: PayCheck = { truth: "unknown", canFinish: false, canBuyAgain: false };

const TRUTHS: readonly PayTruth[] = ["confirmed", "charged", "not_charged", "unknown"];

/** An older server's answer, which has only `status`. `failed` and `expired`
 *  took no money; whether another purchase may start is not known, so it is
 *  not offered. Anything else is not an answer about the money. */
function truthOfStatus(status: unknown): PayCheck {
  if (status === "paid") return { truth: "confirmed", canFinish: false, canBuyAgain: false };
  if (status === "failed" || status === "expired") return { truth: "not_charged", canFinish: false, canBuyAgain: false };
  if (status === "requires_action") return { truth: "not_charged", canFinish: true, canBuyAgain: false };
  return PAY_UNKNOWN;
}

/** The server's answer as the four states. Whatever arrives, the result
 *  never offers a payment unless the truth is not_charged. */
export function payCheckFrom(answer: unknown): PayCheck {
  if (!answer || typeof answer !== "object") return PAY_UNKNOWN;
  const a = answer as Record<string, unknown>;
  if (a.payment === undefined) return truthOfStatus(a.status);
  const truth = TRUTHS.find((t) => t === a.payment);
  if (!truth) return PAY_UNKNOWN;
  if (truth !== "not_charged") return { truth, canFinish: false, canBuyAgain: false };
  const canFinish = a.can_finish === true;
  return { truth, canFinish, canBuyAgain: !canFinish && a.can_buy_again === true };
}

/** What the screen may offer next. `check_again` only reads. */
export type PayNext = "finish" | "buy_again" | "check_again" | "none";

export type PayTruthView = {
  /** Catalog keys (pay.truth.*), English and Spanish. */
  title: string;
  line: string;
  next: PayNext;
  /** Whether the screen keeps reading: the answer can still change. */
  watch: boolean;
  /** The purchase is over: its request id is let go. */
  over: boolean;
};

/** One state, one text, and the only button it may draw. `holdsRequest`: this
 *  phone still has the purchase's request id (it is lost when the app closes),
 *  without which nothing can be finished from here. */
export function payTruthView(check: PayCheck, holdsRequest: boolean): PayTruthView {
  switch (check.truth) {
    case "confirmed":
      return { title: "pay.truth.confirmedTitle", line: "pay.truth.confirmedLine", next: "none", watch: false, over: true };
    case "charged":
      return { title: "pay.truth.chargedTitle", line: "pay.truth.chargedLine", next: "check_again", watch: true, over: false };
    case "not_charged":
      if (check.canFinish) {
        return holdsRequest
          ? { title: "pay.truth.unfinishedTitle", line: "pay.truth.unfinishedLine", next: "finish", watch: true, over: false }
          : { title: "pay.truth.notChargedTitle", line: "pay.truth.unfinishedGoneLine", next: "check_again", watch: true, over: false };
      }
      return { title: "pay.truth.notChargedTitle", line: "pay.truth.notChargedLine", next: check.canBuyAgain ? "buy_again" : "none", watch: false, over: true };
    default:
      return { title: "pay.truth.unknownTitle", line: "pay.truth.unknownLine", next: "check_again", watch: true, over: false };
  }
}

/** Whether a screen in this state may draw anything that pays. */
export function mayPay(next: PayNext): boolean {
  return next === "finish" || next === "buy_again";
}
