"use client";

// Where a new owner is (MESITA-5769): the three steps from sign-in to a
// claimed place, the one they are on in black, the ones behind them ticked.
// The same three the sign-in page lists, so every screen of the way in says
// the same thing. It ends at the claim: the money steps after it are Onboard's.

import { Check } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

export type OnboardingStep = 1 | 2 | 3;

const KEYS = ["onboarding.signIn", "onboarding.find", "onboarding.prove"] as const;

export function OnboardingSteps({ current, className }: { current: OnboardingStep; className?: string }) {
  const t = useT();
  return (
    <nav aria-label={t("onboarding.label")} className={className}>
      <ol className="grid grid-cols-3 gap-2">
        {KEYS.map((key, i) => {
          const n = (i + 1) as OnboardingStep;
          const done = n < current;
          const here = n === current;
          return (
            <li
              key={key}
              aria-current={here ? "step" : undefined}
              className={cn(
                "flex flex-col gap-1.5 border-t-2 pt-2 text-xs leading-snug sm:text-sm",
                here ? "border-foreground text-foreground font-semibold" : done ? "border-foreground/40 text-muted-foreground" : "border-border text-muted-foreground",
              )}
            >
              <span className="inline-flex items-center gap-1 tabular-nums">
                {done ? <Check className="size-3.5" aria-hidden /> : <span aria-hidden>{n}</span>}
              </span>
              <span>{t(key)}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
