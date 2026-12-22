// A place's onboarding (MESITA-5597): a place sells prepaid balance only with
// the terms accepted, Stripe connected and a balance limit Mesita approved. The
// terms come first; Stripe and the request in either order (MESITA-7407). The
// twin of supabase/functions/_shared/business/onboarding-state.ts as Business
// reads it (business-place-get,
// `onboarding`). Display only: every lock here is the server's answer, and
// the server repeats each one when the step is tried (MESITA-5577). A step
// the server could not read is "unknown": never drawn open, never drawn done.

import { type CreditLineView, lastRejection } from "@/lib/credit-lines";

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

/** done      the step is done
 *  open      it can be tried now
 *  locked    a step before it is not done
 *  unknown   the server could not read this step, or the one that locks it
 *  review    the last step only: Mesita is reading the request
 *  rejected  the request only: Mesita did not approve the last one; the owner
 *            can send another */
export type StepStatus = "done" | "open" | "locked" | "unknown" | "review" | "rejected";

export type OnboardSteps = {
  /** Sign the Commerce agreement. */
  account: StepStatus;
  /** Connect Stripe. */
  stripe: StepStatus;
  /** The request half of Get your limits. */
  request: StepStatus;
  /** Mesita's half of Get your limits. */
  approval: StepStatus;
  /** GET YOUR LIMITS (MESITA-7661, Pato 2026-12-22): the request and Mesita's
   *  answer drawn as one step. `open` or `rejected` offers Request; `review`
   *  waits with no button (Mesita is reading it, or approved it and the limit
   *  waits for Stripe: `approved`); `done` once a limit is live. */
  limits: StepStatus;
  /** Mesita approved the request; the limit goes live when Stripe is ready. */
  approved: boolean;
  /** Mesita's reason on the last request, when `request` is "rejected"; null
   *  when none was written. */
  rejection: string | null;
  /** The place holds a live balance limit: onboarding is finished. */
  complete: boolean;
};

/** `done` when the step is done, `unknown` when its own read failed, else
 *  what the step before it allows. */
function gated(own: boolean | null, before: boolean | null): StepStatus {
  if (own === true) return "done";
  if (own === null) return "unknown";
  return before === true ? "open" : before === null ? "unknown" : "locked";
}

/** The steps, from the server's onboarding state (the page draws three:
 *  `account`, `stripe`, `limits`). `lines` (the place's
 *  requests, business-payments-get) says where an unfinished request stands. */
export function onboardSteps(o: OnboardingState, lines: readonly CreditLineView[]): OnboardSteps {
  const account: StepStatus = o.credit_account_signed === true ? "done" : o.credit_account_signed === null ? "unknown" : "open";
  const stripe = gated(o.stripe_ready, o.credit_account_signed);
  const complete = o.has_approved_line === true;
  let request = gated(o.has_approved_line, o.credit_account_signed);
  let approval: StepStatus = complete ? "done" : "locked";
  let rejection: string | null = null;
  // A request on record stands whatever the other steps say.
  if (!complete && lines.some((l) => l.state === "approved")) request = approval = "done";
  else if (!complete && lines.some((l) => l.state === "pending")) {
    request = "done";
    approval = "review";
  } else if (request === "open") {
    const reason = lastRejection(lines);
    if (reason !== null) {
      request = "rejected";
      rejection = reason || null;
    }
  }
  const approved = !complete && approval === "done";
  const limits: StepStatus = complete ? "done" : approved || approval === "review" ? "review" : request;
  return { account, stripe, request, approval, limits, approved, rejection, complete };
}

/** Whether the place is onboarded, so Payments shows its management view
 *  rather than the onboarding steps (MESITA-5683, MESITA-6353): not until the
 *  first balance limit is live (accepted terms, Mesita's approval and a Stripe
 *  account that charges).
 *  ONE-WAY (MESITA-5865): a place that has ever held a live limit stays
 *  onboarded; a limit that ended since, or a Stripe account that stopped charging,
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
