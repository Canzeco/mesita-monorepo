"use client";

// The create steps (MESITA-3140), the consumer app's Generate line
// (the web guest app's GeneratingPlace, MESITA-2935): a new place takes about ten
// seconds, measured (6.6–12.9 s), so the line names the step the create is
// on. The steps are the create run's own (_shared/places/create-place.ts) and
// advance on a timer, never past the last.

import { useEffect, useState } from "react";
import { useT } from "@/i18n/useT";

// The words come from the console's catalogs (profile.generate*).
const STEPS = [
  { at: 0, key: "profile.generateReading" },
  { at: 3000, key: "profile.generateWriting" },
  { at: 8000, key: "profile.generateAlmost" },
] as const;

export function GenerateSteps() {
  const t = useT();
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = STEPS.slice(1).map((s, i) => window.setTimeout(() => setStep(i + 1), s.at));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);
  return (
    <span role="status" className="flex flex-col items-center gap-2 text-center">
      {/* Three short bars, one per step: the step the create is on and the
          ones behind it are ink, the ones ahead are grey. */}
      <span className="flex gap-1" aria-hidden>
        {STEPS.map((s, i) => (
          <span
            key={s.key}
            className={`h-1 w-6 rounded-full transition-colors ${i <= step ? "bg-foreground" : "bg-muted"}`}
          />
        ))}
      </span>
      <span className="flex flex-col items-center">
        <span key={step} className="text-ds-subhead font-semibold">
          {t(STEPS[step].key)}…
        </span>
        <span className="text-muted-foreground mt-0.5 text-ds-caption-1">{t("profile.generateAbout")}</span>
      </span>
    </span>
  );
}
