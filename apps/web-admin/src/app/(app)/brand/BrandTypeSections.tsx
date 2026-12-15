// Brand › Typography, Type scale.

import { BRAND_TYPE, BRAND_TYPE_SCALE, BRAND_TYPE_WEIGHTS } from "@/components/brand/brand-data";
import { Section } from "./brand-parts";
import { BOLD, WORDMARK_STEP } from "./brand-values";

export function TypographySection() {
  return (
    <Section title="Typography">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="border-border rounded-xl border p-5">
          <p className="font-display text-3xl font-semibold tracking-tight">
            Descubre, reserva
          </p>
          <p className="text-muted-foreground mt-3 font-mono type-label">
            {BRAND_TYPE.display.family} · {BRAND_TYPE.display.token}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {BRAND_TYPE.display.use}
          </p>
        </div>
        <div className="border-border rounded-xl border p-5">
          <p className="text-base">
            The quick brown fox jumps over the lazy dog.
          </p>
          <p className="text-muted-foreground mt-3 font-mono type-label">
            {BRAND_TYPE.body.family} · {BRAND_TYPE.body.token}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {BRAND_TYPE.body.use}
          </p>
        </div>
        <div className="border-border rounded-xl border p-5">
          <p
            style={{
              fontFamily: `var(${BRAND_TYPE.wordmark.token})`,
              fontSize: `var(${WORDMARK_STEP.token})`,
              lineHeight: `var(${WORDMARK_STEP.lineToken})`,
              fontWeight: `var(${BOLD.token})`,
            }}
          >
            Mesita
          </p>
          <p className="text-muted-foreground mt-3 font-mono type-label">
            {BRAND_TYPE.wordmark.family} · {BRAND_TYPE.wordmark.token}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {BRAND_TYPE.wordmark.use}
          </p>
        </div>
      </div>
    </Section>
  );
}

export function TypeScaleSection() {
  return (
    <Section
      title="Type scale"
      hint="One scale for every product: each step is a size and a line height, written as --type-size-* and --type-line-* in rem. Pixels are at a 16px root. Nothing is smaller than the floor."
    >
      <div className="border-border overflow-hidden rounded-xl border">
        {BRAND_TYPE_SCALE.map((s) => (
          <div
            key={s.step}
            className="border-border flex flex-col gap-1 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-4"
          >
            <span className="w-16 shrink-0 font-mono text-xs font-semibold">{s.step}</span>
            <span
              className="min-w-0 truncate sm:w-56 sm:shrink-0"
              style={{ fontSize: `var(${s.token})`, lineHeight: `var(${s.lineToken})` }}
            >
              Buy Credits
            </span>
            <span className="text-muted-foreground min-w-0 type-body">
              <span className="font-mono">
                {s.size}/{s.line}px
              </span>{" "}
              · {s.use}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {BRAND_TYPE_WEIGHTS.map((w) => (
          <div key={w.token} className="border-border rounded-xl border p-4">
            <p className="text-lg" style={{ fontWeight: `var(${w.token})` }}>
              Pay Bill
            </p>
            <p className="text-muted-foreground mt-1 font-mono type-label">
              {w.name} {w.value} · {w.token}
            </p>
            <p className="text-muted-foreground mt-1 text-xs leading-relaxed">{w.use}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
