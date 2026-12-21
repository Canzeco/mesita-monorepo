"use client";

// Where a new owner is (MESITA-5769): the three steps from sign-in to a
// claimed place as three equal pills (MESITA-6642): the one they are on
// ink, the ones behind them grey with a green tick, the next outlined.
// The claim's dialog and page draw it at the third step. It ends at the
// claim: the money steps after it are Payments' own (OnboardingView).

import { Check } from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

type OnboardingStep = 1 | 2 | 3;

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
                "flex min-h-14 items-center gap-3 rounded-2xl px-3 py-2 text-ds-caption-1 leading-snug sm:gap-3 sm:px-4 sm:text-ds-subhead",
                here
                  ? "bg-foreground text-background font-bold"
                  : done
                    ? "bg-muted text-muted-foreground font-semibold"
                    : "border-border text-muted-foreground border font-semibold",
              )}
            >
              <span
                className={cn(
                  "hidden size-7 shrink-0 items-center justify-center rounded-full text-ds-subhead font-extrabold tabular-nums sm:flex",
                  here ? "bg-background text-foreground" : done ? "bg-action-buy-credits text-ds-ink" : "border-border border-[1.5px]",
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : <span aria-hidden>{n}</span>}
              </span>
              <span>{t(key)}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
