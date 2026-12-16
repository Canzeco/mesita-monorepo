// Payouts (MESITA-7133): the words the two pages read for each server state.
// Pure. No raw code is ever shown alone: an unknown one says so in words.

import { formatCountOf, formatShortDate, formatUtcDay, money } from "@/lib/format";
import type { PayoutItem, PayoutsData, PayoutSection } from "./actions";
import type { RowOutcome } from "./press";

export const SECTION: Record<Exclude<PayoutSection, "ready">, string> = {
  problem: "Problems",
  needs_bank: "Needs bank account",
  clearing: "Clearing",
  on_hold: "On hold",
  waiting: "Waiting for the restaurant",
  not_recovered: "Not recovered",
  on_its_way: "On its way",
  paid: "Paid",
};

/** Why nothing can be paid yet, in one line. */
export const CLOSED: Record<"not_available" | "stripe_off" | "not_set_up", string> = {
  not_available: "Payouts are not open yet: they are turned off in Mesita.",
  stripe_off: "Payouts are not open yet: Mesita has no Stripe key to send them with.",
  not_set_up: "Payouts are not open yet: this page's Stripe account is not set up.",
};

/** Stripe's reason a payout failed. */
function failure(code: string | null): string {
  switch (code) {
    case "insufficient_funds":
      return "The Stripe account did not hold enough money";
    case "payout_method_closed":
      return "The bank account is closed";
    case "payout_method_declined":
    case "payout_method_restricted":
      return "The bank refused it";
    case "confirmation_required":
      return "Stripe asks for a person to confirm it";
    case null:
      return "Stripe could not send it";
    default:
      if (code.startsWith("payout_method_")) return `The bank account did not work (${code})`;
      return `Stripe could not send it (${code})`;
  }
}

/** A row's date and reason, in plain words. "" when the section says it all. */
export function rowNote(r: PayoutItem): string {
  switch (r.why) {
    case "not_confirmed":
      return "Stripe never confirmed it. Trying again never pays twice.";
    case "check_stripe":
      return "Stripe never confirmed it, and it is too old to try again. Look for it in Stripe.";
    case "no_account":
      return "Their account was deleted: there is nobody to pay.";
    case "account_closed":
      return "They closed their account without a bank account.";
    case "place_owes":
      return "Stripe never confirmed it, and the restaurant's payment went back. It waits until the restaurant pays again.";
    case "bank_changed":
      return `Bank account changed, can be paid ${r.at ? formatShortDate(r.at) : "soon"}`;
    case "disputed":
      return "A purchase with their code is in dispute";
    case "owed_back":
      return `They owe back ${money(r.owed_back_cents, r.currency)}`;
    case "below_minimum":
      return "Under the least Mesita sends at once";
    case "waits_for_payout":
      return "Waits for the payment in Problems";
  }
  if (r.stands === "clearing") return r.at ? `Clears ${formatUtcDay(r.at)}` : "No date yet";
  if (r.stands === "not_recovered") return r.at ? `Given up ${formatShortDate(r.at)}. Mesita does not pay it.` : "Mesita does not pay it.";
  if (r.stands === "on_its_way") return r.at ? `Sent ${formatShortDate(r.at)}` : "";
  if (r.stands === "paid") return r.at ? formatShortDate(r.at) : "";
  if (r.stands === "problem") return `${failure(r.why)}.`;
  if (r.stands === "needs_bank" && r.why) return `${failure(r.why)}. They add another one.`;
  if (r.owed_back_cents > 0) return `${money(r.owed_back_cents, r.currency)} they owe back is taken off`;
  return "";
}

/** What one row of a press came to. */
export function outcomeWords({ row, result: r }: RowOutcome): string {
  if (r.ok) return "Sent";
  switch (r.code) {
    case "no_answer":
    case "failed":
      return "No answer, so it may have been sent. Pay again: it never pays twice.";
    case "stripe":
      return "Stripe did not confirm it. Try again: it never pays twice.";
    case "refused":
    case "not_available":
      return "Not sent: payouts are not open.";
    case "stripe_off":
    case "not_set_up":
      return "Not sent: the Stripe account is not set up.";
    case "changed":
      return r.amount_cents === null ? "Not sent: the amount changed. Look and pay again." : `Not sent: it is now ${money(r.amount_cents, row.currency)}. Look and pay again.`;
    case "not_enough_money":
      return "Not sent: the Stripe account does not hold enough money.";
    case "needs_bank":
      return r.failure_code ? `Not sent: ${failure(r.failure_code).toLowerCase()}.` : "Not sent: no bank account.";
    case "bank_changed":
      return `Not sent: the bank account changed${r.payable_at ? `, pay from ${formatShortDate(r.payable_at)}` : ""}.`;
    case "not_settled":
      return "Not sent: the restaurant's money is not here.";
    case "already_paid":
      return "It was already paid.";
    case "nothing_ready":
    case "gone":
      return "Not sent: nothing is ready for them now.";
    case "below_minimum":
      return "Not sent: under the least Mesita sends at once.";
    case "needs_staff":
      return `Not sent: ${failure(r.failure_code)}.`;
    case "canceled":
      return "Not sent: that payment was canceled. Pay again.";
    case "check_stripe":
      return "Not sent: an older payment was never confirmed. Look for it in Stripe.";
    default:
      return `Not sent (${r.code ?? "no reason given"}).`;
  }
}

/** What a press will send, one line per currency, from the rows picked. */
export function pickedTotals(rows: PayoutItem[]): { people: number; lines: string[] } {
  const people = (some: PayoutItem[]) => new Set(some.map((r) => r.consumer_id)).size;
  const currencies = [...new Set(rows.map((r) => r.currency))].sort();
  return {
    people: people(rows),
    lines: currencies.map((c) => {
      const mine = rows.filter((r) => r.currency === c);
      return `${money(mine.reduce((t, r) => t + r.amount_cents, 0), c)} to ${formatCountOf(people(mine), "person", "people")}`;
    }),
  };
}

/** What is short in the Stripe account, or null. */
export function shortWords(d: PayoutsData): string | null {
  if (!d.money.open || d.money.available_usd_cents === null) return null;
  if (d.short_usd_cents === null) return "Today's exchange rate is missing, so Mesita can't say whether the Stripe account covers all of it.";
  if (d.short_usd_cents <= 0) return null;
  const rate = d.rate_date ? ` at the ${formatUtcDay(d.rate_date)} exchange rate, before Stripe's own rate and fee` : "";
  return `About ${money(d.short_usd_cents, "usd")} short: everything ready needs about ${money(d.needs_usd_cents, "usd")}${rate}.`;
}
