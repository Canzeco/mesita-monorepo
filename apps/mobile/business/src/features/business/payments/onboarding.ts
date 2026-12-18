import type { CreditLineView } from "./credit";
import type { Guarantor } from "./guarantor";

// THE THREE ONBOARDING STEPS: a cited port of web-business lib/onboarding.ts
// (MESITA-5683, MESITA-5865, MESITA-6353). Each step is null when the
// server's read failed; an unread step counts as onboarded, so a failed read
// never hides the switches.

export type OnboardingState = {
  stripe_ready: boolean | null;
  credit_account_signed: boolean | null;
  has_approved_line: boolean | null;
  ever_approved_line: boolean | null;
};

/** MESITA-6751: `accept` is step 3 once Mesita approved a line the owner has not accepted. */
export type StepStatus = "done" | "open" | "locked" | "unknown" | "review" | "rejected" | "accept";
export type OnboardSteps = { stripe: StepStatus; account: StepStatus; line: StepStatus; rejection: string | null; complete: boolean };

function gated(own: boolean | null, before: boolean | null): StepStatus {
  if (own === true) return "done";
  if (own === null) return "unknown";
  return before === true ? "open" : before === null ? "unknown" : "locked";
}

export function onboardSteps(o: OnboardingState, lines: readonly CreditLineView[]): OnboardSteps {
  const stripe: StepStatus = o.stripe_ready === true ? "done" : o.stripe_ready === null ? "unknown" : "open";
  const account = gated(o.credit_account_signed, o.stripe_ready);
  const before = o.stripe_ready === false || o.credit_account_signed === false ? false : o.stripe_ready === null || o.credit_account_signed === null ? null : true;
  let line = gated(o.has_approved_line, before);
  let rejection: string | null = null;
  if (line === "open") {
    const latest = lines.filter((l) => l.kind === "signed").sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0] ?? null;
    if (lines.some((l) => l.state === "to_accept")) line = "accept";
    else if (lines.some((l) => l.state === "pending")) line = "review";
    else if (latest?.state === "rejected") {
      line = "rejected";
      rejection = latest.decision_note?.trim() || null;
    }
  }
  return { stripe, account, line, rejection, complete: o.has_approved_line === true };
}

/** Onboard until the first credit line is approved; one-way after. */
export function placeOnboarded(o: Pick<OnboardingState, "ever_approved_line">): boolean {
  return o.ever_approved_line !== false;
}

export const SETUP_STEPS = [
  { key: "stripe", title: "Create Stripe account" },
  { key: "credits", title: "Open your Credits account" },
  // MESITA-7125: shown only while the Commerce agreement's text asks for one.
  { key: "guarantor", title: "Your guarantor signs" },
  { key: "payments", title: "Turn on payments" },
] as const;
export type StepKey = (typeof SETUP_STEPS)[number]["key"];
export type Three = Record<StepKey, StepStatus>;

const GUARANTOR_STATUS: Record<Guarantor["state"], StepStatus> = { needs_contract: "locked", none: "open", invited: "review", signed: "done" };

/** The three steps from the server's facts (web OnboardingView, MESITA-6736):
 *  step 2 is the Commerce agreement and the credit line together, done when a
 *  line is approved; step 3 has nothing to do here. */
export function threeSteps(steps: OnboardSteps, guarantor: Guarantor | null): Three {
  const credits: StepStatus =
    steps.line === "done"
      ? "done"
      : steps.stripe !== "done"
        ? steps.stripe === "unknown"
          ? "unknown"
          : "locked"
        : steps.account === "unknown"
          ? "unknown"
          : steps.account === "open"
            ? "open"
            : steps.line;
  return { stripe: steps.stripe, credits, guarantor: guarantor ? GUARANTOR_STATUS[guarantor.state] : "done", payments: steps.complete ? "done" : "locked" };
}

/** The step that asks for something now, or null. */
export function currentStep(three: Three): StepKey | null {
  // While Mesita reviews, or before an Accept the server would refuse, the
  // guarantor's signature is what is left to do (web OnboardingView).
  if ((three.credits === "review" || three.credits === "accept") && (three.guarantor === "open" || three.guarantor === "review")) return "guarantor";
  for (const s of SETUP_STEPS) {
    const status = three[s.key];
    if (status === "done") continue;
    return status === "open" || status === "review" || status === "rejected" || status === "accept" ? s.key : null;
  }
  return null;
}
