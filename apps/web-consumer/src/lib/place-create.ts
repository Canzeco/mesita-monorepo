// The paid add's words and decisions (MESITA-5180), kept pure so the money
// rules are tested without a screen: the price as the guest reads it, a
// refused start in the guest's words, and what the return screen says for
// each payment status. Never the word "fee".

import type {
  PlaceCreatePayment,
  StartPlaceCreateAnswer,
} from "@/lib/api/place-create";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { href } from "@/lib/routes/href";
import { placeHref } from "@/lib/place-route";

/** "US$1", "US$1.50": dollars, never a bare "$" (it reads as pesos in
 *  Mexico); whole dollars drop the cents. */
export function placeCreatePrice(cents: number): string {
  return moneyLabel(cents, "USD");
}

/** A refused start, in the guest's words. */
export const START_REFUSED: Record<string, string> = {
  sign_in: "Sign in to add a place to Mesita.",
  create_off: "Adding places is paused right now. Try again later.",
  verdict: "This place can't be added to Mesita.",
  too_many_open:
    "You have a few payments still open. Finish one, or wait 30 minutes, then try again.",
  slow_down: "Too many tries from this network. Try again in an hour.",
  create_quota_exceeded:
    "You've reached the daily limit for adding new places. Try again tomorrow.",
  invalid: "Couldn't start this payment. Try again.",
  stripe_unavailable: "Payments aren't available right now. Try again soon.",
  limit_unavailable: "Couldn't start this payment. Try again soon.",
  network: "Couldn't reach Mesita. Check your connection and try again.",
};

/** Refusals a second tap may fix; the rest keep Pay off. */
const RETRYABLE = new Set([
  "invalid",
  "stripe_unavailable",
  "limit_unavailable",
  "network",
  "slow_down",
]);

/** What the confirm does with a start answer. Checkout is reached ONLY
 *  from a `checkout` answer: no answer, no Checkout. */
export type PaidConfirmStep =
  | { go: "checkout"; url: string }
  | { go: "open"; href: string }
  | { go: "free" }
  | { go: "message"; text: string; retry: boolean };

export function paidConfirmStep(answer: StartPlaceCreateAnswer): PaidConfirmStep {
  switch (answer.kind) {
    case "checkout":
      return { go: "checkout", url: answer.url };
    case "exists":
      return { go: "open", href: placeHref(answer.place.slug || answer.place.id) };
    case "free":
      return { go: "free" };
    case "refused": {
      // The verdict's own reason (too few reviews, not a restaurant) says
      // more than ours; every other code uses our words.
      const text =
        answer.code === "verdict" && answer.error
          ? answer.error
          : (START_REFUSED[answer.code] ?? START_REFUSED.invalid);
      return { go: "message", text, retry: RETRYABLE.has(answer.code) };
    }
  }
}

/** Where Stripe returns: Add a place's done page; the server appends
 *  `?place_create=<row_id>` (and `&cancel=1` on cancel). */
export function placeCreateReturnUrl(origin: string): string {
  return `${origin}${href("searchAddDone")}`;
}

/** Ask again every 2 s for up to 30 s (contract). */
export const RETURN_POLL_MS = 2_000;
export const RETURN_POLL_FOR_MS = 30_000;

/** What the return screen shows. `poll` asks again; `open` leaves for the
 *  place. */
export type ReturnView =
  | { kind: "open"; href: string }
  | { kind: "poll" }
  | { kind: "done"; tone: "ok" | "info" | "error"; title: string; line: string };

const STILL_GOING = new Set(["open", "paid", "creating"]);

export function placeCreateReturnView(
  payment: PlaceCreatePayment,
  opts: { elapsedMs: number; cancelled: boolean },
): ReturnView {
  const name = payment.name?.trim() || "this place";
  const price = placeCreatePrice(payment.amount_cents);
  if (payment.status === "created" && payment.place) {
    return {
      kind: "open",
      href: placeHref(payment.place.slug || payment.place.id),
    };
  }
  if (payment.status === "refunded" || payment.status === "refund_pending") {
    return {
      kind: "done",
      tone: "error",
      title: "Couldn't add this place",
      line: `We couldn't add ${name}. Your ${price} is on its way back.`,
    };
  }
  if (payment.status === "expired" || (opts.cancelled && payment.status === "open")) {
    return {
      kind: "done",
      tone: "info",
      title: "Payment not finished",
      line: "Your payment didn't finish. Nothing was charged.",
    };
  }
  if (payment.status === "disputed") {
    return {
      kind: "done",
      tone: "info",
      title: "Payment under review",
      line: `This payment for ${name} is under review.`,
    };
  }
  // open · paid · creating (and a `created` with no place yet): ask again
  // until 30 s, then the cron finishes it.
  if (
    (STILL_GOING.has(payment.status) || payment.status === "created") &&
    opts.elapsedMs < RETURN_POLL_FOR_MS
  ) {
    return { kind: "poll" };
  }
  return {
    kind: "done",
    tone: "ok",
    title: "Adding your place",
    line: `We're adding ${name}. It'll be on Mesita in a few minutes.`,
  };
}
