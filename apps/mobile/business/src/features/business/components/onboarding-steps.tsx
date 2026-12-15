import { Steps } from "@/components/steps";

import type { BusinessT } from "../access/words";

const KEYS = ["onboarding.signIn", "onboarding.find", "onboarding.prove"] as const;

/** The three steps of the way in (web-business OnboardingSteps): sign in,
 *  find your place, prove it's yours. */
export function OnboardingSteps({ current, t }: { current: 1 | 2 | 3; t: BusinessT }) {
  return <Steps labels={KEYS.map((k) => t(k))} current={current - 1} />;
}
