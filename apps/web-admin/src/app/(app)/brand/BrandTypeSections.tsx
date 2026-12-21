// Brand › Typography, Type scale.

import { BRAND_TYPE, BRAND_TYPE_SCALE, BRAND_TYPE_WEIGHTS } from "@/components/brand/brand-data";
import { Section } from "./brand-parts";
import { BOLD, WORDMARK_STEP } from "./brand-values";

export function TypographySection() {
  return (
    <Section title="Typography">
      <div className="grid grid-cols-1 gap-ds-lg sm:grid-cols-3">
        <div className="border-ds-separator rounded-ds-lg border p-ds-xl">
          <p className="font-display text-3xl font-semibold tracking-tight">
            Descubre, reserva
          </p>
          <p className="text-ds-muted mt-ds-md font-mono text-ds-caption-2">
            {BRAND_TYPE.display.family} · {BRAND_TYPE.display.token}
          </p>
          <p className="text-ds-muted mt-ds-xs text-ds-caption-1">
            {BRAND_TYPE.display.use}
          </p>
        </div>
        <div className="border-ds-separator rounded-ds-lg border p-ds-xl">
          <p className="text-base">
            The quick brown fox jumps over the lazy dog.
          </p>
          <p className="text-ds-muted mt-ds-md font-mono text-ds-caption-2">
            {BRAND_TYPE.body.family} · {BRAND_TYPE.body.token}
          </p>
          <p className="text-ds-muted mt-ds-xs text-ds-caption-1">
            {BRAND_TYPE.body.use}
          </p>
        </div>
        <div className="border-ds-separator rounded-ds-lg border p-ds-xl">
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
          <p className="text-ds-muted mt-ds-md font-mono text-ds-caption-2">
            {BRAND_TYPE.wordmark.family} · {BRAND_TYPE.wordmark.token}
          </p>
          <p className="text-ds-muted mt-ds-xs text-ds-caption-1">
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
      <div className="border-ds-separator overflow-hidden rounded-ds-lg border">
        {BRAND_TYPE_SCALE.map((s) => (
          <div
            key={s.step}
            className="border-ds-separator flex flex-col gap-ds-xs border-b px-ds-lg py-ds-md last:border-b-0 sm:flex-row sm:items-baseline sm:gap-ds-lg"
          >
            <span className="w-16 shrink-0 font-mono text-ds-caption-1 font-semibold">{s.step}</span>
            <span
              className="min-w-0 truncate sm:w-56 sm:shrink-0"
              style={{ fontSize: `var(${s.token})`, lineHeight: `var(${s.lineToken})` }}
            >
              Buy Credits
            </span>
            <span className="text-ds-muted min-w-0 text-ds-footnote">
              <span className="font-mono">
                {s.size}/{s.line}px
              </span>{" "}
              · {s.use}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-ds-lg grid grid-cols-1 gap-ds-md sm:grid-cols-2">
        {BRAND_TYPE_WEIGHTS.map((w) => (
          <div key={w.token} className="border-ds-separator rounded-ds-lg border p-ds-lg">
            <p className="text-ds-headline" style={{ fontWeight: `var(${w.token})` }}>
              Pay Bill
            </p>
            <p className="text-ds-muted mt-ds-xs font-mono text-ds-caption-2">
              {w.name} {w.value} · {w.token}
            </p>
            <p className="text-ds-muted mt-ds-xs text-ds-caption-1 leading-relaxed">{w.use}</p>
          </div>
        ))}
      </div>
    </Section>
  );
}
