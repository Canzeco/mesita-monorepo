import type { CreditLineView } from "./credit";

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
