// A place's onboarding (MESITA-5597, Genesis A1): a place sells credits only
// after a signed Commerce agreement, Stripe Connect and an approved credit line,
// in that order (MESITA-7260). The twin of supabase/functions/_shared/business/
// onboarding-state.ts as Business reads it (business-place-get,
// `onboarding`). Display only: every lock here is the server's answer, and
// the server repeats each one when the step is tried (MESITA-5577). A step
// the server could not read is "unknown": never drawn open, never drawn done.

import type { CreditLineView } from "@/lib/credit-lines";

/** Each step is `null` when the server's read failed. */
export type OnboardingState = {
  stripe_ready: boolean | null;
  credit_account_signed: boolean | null;
  has_approved_line: boolean | null;
  /** MESITA-5865: a line was ever approved, ended or not. Business's place
   *  list sends this step alone; the others then read as unknown. */
  ever_approved_line: boolean | null;
};

const step = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** The server's `onboarding`, or every step unknown (an older server, a
 *  malformed answer). */
export function readOnboarding(v: unknown): OnboardingState {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    stripe_ready: step(o.stripe_ready),
    credit_account_signed: step(o.credit_account_signed),
    has_approved_line: step(o.has_approved_line),
    ever_approved_line: step(o.ever_approved_line),
  };
}

/** done     the server says the step is done
 *  open     the step before it is done: this one can be tried
 *  locked   the step before it is not done
 *  unknown  the server could not read this step, or the one that locks it
 *  review   step 3 only: a request waits for Mesita
 *  rejected step 3 only: the last request was not approved; it can be sent again
 *  accept   step 3 only: Mesita approved a line; the owner accepts it (MESITA-6751) */
export type StepStatus = "done" | "open" | "locked" | "unknown" | "review" | "rejected" | "accept";

export type OnboardSteps = {
  stripe: StepStatus;
  account: StepStatus;
  line: StepStatus;
  /** Mesita's reason on the last request, when `line` is "rejected". */
  rejection: string | null;
  /** The place holds an approved credit line: onboarding is finished. */
  complete: boolean;
};

/** `done` when the step is done, `unknown` when its own read failed, else
 *  what the step before it allows. */
function gated(own: boolean | null, before: boolean | null): StepStatus {
  if (own === true) return "done";
  if (own === null) return "unknown";
  return before === true ? "open" : before === null ? "unknown" : "locked";
}

/** The three steps, from the server's onboarding state. `lines` (the server's
 *  credit lines, business-payments-get) only says how an open step 3 reads:
 *  In review while a request waits, the reason after a rejection. */
export function onboardSteps(o: OnboardingState, lines: readonly CreditLineView[]): OnboardSteps {
  // The signature first, then Stripe (MESITA-7260).
  const account: StepStatus = o.credit_account_signed === true ? "done" : o.credit_account_signed === null ? "unknown" : "open";
  const stripe = gated(o.stripe_ready, o.credit_account_signed);
  // The credit line needs both.
  const before = o.stripe_ready === false || o.credit_account_signed === false
    ? false
    : o.stripe_ready === null || o.credit_account_signed === null
      ? null
      : true;
  let line = gated(o.has_approved_line, before);
  let rejection: string | null = null;
  if (line === "open") {
    const signed = lines.filter((l) => l.kind === "signed");
    const latest = signed.slice().sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0] ?? null;
    if (lines.some((l) => l.state === "to_accept")) line = "accept";
    else if (lines.some((l) => l.state === "pending")) line = "review";
    else if (latest?.state === "rejected") {
      line = "rejected";
      rejection = latest.decision_note?.trim() || null;
    }
  }
  return { stripe, account, line, rejection, complete: o.has_approved_line === true };
}

/** Whether the place is onboarded, so Payments shows its management view
 *  rather than the three onboarding steps (MESITA-5683, MESITA-6353, Genesis
 *  A1 point 33): not until the first credit line is approved (which needs a
 *  Stripe account that charges and the signed Commerce agreement first).
 *  ONE-WAY (MESITA-5865): a place that has ever held an approved line stays
 *  onboarded; a line ended since, or a Stripe account that stopped charging,
 *  shows on the management view (the request button, the Connect Stripe
 *  dot), never as a way back to the steps. The one rule for the side menu,
 *  for Payments and for the money pages' lock (MESITA-7102: a place that loses
 *  Stripe or its credits still sees its guests, what it owes and what it was
 *  paid); derived on each read, never stored.
 *  An unread step is unknown, never "no": it counts as onboarded, so a
 *  failed read cannot lock an owner out of the management view. */
export function placeOnboarded(o: Pick<OnboardingState, "ever_approved_line">): boolean {
  return o.ever_approved_line !== false;
}
