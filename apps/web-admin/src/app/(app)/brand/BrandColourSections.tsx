// Brand › Mesita Pink, Action colours, Status colours, Gradients.

import { Chip, StatusChip } from "@/components/admin-ui";
import { BRAND_ACTIONS, BRAND_PINK_RAMP, BRAND_ROLES, BRAND_STATUSES } from "@/components/brand/brand-data";
import { aaVerdict, Section, TokenLine } from "./brand-parts";
import { actionName, PINK_STEP, PINK_TEXT_STEP, statusesOf } from "./brand-values";

export function MesitaPinkSection() {
  return (
    <Section
      title="Mesita Pink"
      hint="One pink across all seven apps. Every step is inside the sRGB gamut, so it renders the same on an sRGB laptop and a P3 phone — raising chroma past these values makes the browser clip it. Ratios are measured against white."
    >
      <div className="border-ds-separator overflow-hidden rounded-ds-lg border">
        {BRAND_PINK_RAMP.map((s) => {
          const verdict = aaVerdict(s.onWhite);
          return (
            <div
              key={s.step}
              className="border-ds-separator flex items-center gap-ds-lg border-b px-ds-lg py-ds-md last:border-b-0"
            >
              <span
                className="border-ds-separator h-9 w-14 shrink-0 rounded-ds-lg border"
                style={{ background: s.hex }}
              />
              <span className="w-10 shrink-0 font-mono text-ds-caption-1 font-semibold">
                {s.step}
              </span>
              <span className="text-ds-muted w-20 shrink-0 font-mono text-ds-caption-2">
                {s.hex}
              </span>
              <span className="text-ds-muted hidden shrink-0 font-mono text-ds-caption-2 sm:inline">
                {s.oklch}
              </span>
              <span className="ml-auto flex shrink-0 items-center text-right font-mono text-ds-caption-2">
                <span className="text-ds-muted hidden min-[400px]:inline">
                  {s.onWhite.toFixed(2)}:1
                </span>
                <Chip tone={verdict.tone} className="ml-ds-sm">
                  {verdict.label}
                </Chip>
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-ds-lg grid grid-cols-1 gap-ds-md sm:grid-cols-3">
        {BRAND_ROLES.map((r) => (
          <div key={r.token} className="border-ds-separator rounded-ds-lg border p-ds-lg">
            <p className="font-mono text-ds-caption-1 font-semibold">{r.token}</p>
            {r.ref && (
              <p className="text-ds-muted mt-0.5 font-mono text-ds-caption-2">
                → {r.ref}
              </p>
            )}
            <p className="text-ds-muted mt-ds-sm text-ds-caption-1 leading-relaxed">
              {r.use}
            </p>
          </div>
        ))}
      </div>

      <div className="border-ds-separator mt-ds-lg rounded-ds-lg border p-ds-lg">
        <p className="text-ds-footnote font-semibold">The rule that bites</p>
        <p className="text-ds-muted mt-ds-sm text-ds-footnote leading-relaxed">
          Mesita Pink is {PINK_STEP?.onWhite ?? "—"}:1 on white — AA for large text and UI
          components, <strong>not</strong> for body text. White on a pink
          button needs ≥16px semibold. Pink text on white at body size must
          use <code className="font-mono">--brand-pink-text</code>.
        </p>
        <div className="mt-ds-md flex flex-wrap items-center gap-ds-md">
          <span className="bg-ds-tint rounded-ds-md px-ds-md py-ds-sm text-ds-subhead font-semibold text-ds-on-dark">
            Correct — 16px semibold
          </span>
          <span className="bg-ds-tint rounded-ds-md px-ds-md py-ds-sm text-ds-caption-2 font-normal text-ds-on-dark opacity-90">
            Too small — fails AA
          </span>
          <span
            className="text-ds-footnote font-semibold"
            style={{ color: "var(--brand-pink-text)" }}
          >
            Pink body text uses {PINK_TEXT_STEP?.step ?? "--brand-pink-text"}
          </span>
        </div>
      </div>
    </Section>
  );
}

export function ActionColoursSection() {
  return (
    <Section
      title="Action colours"
      hint="One colour per thing a person does, and what it means. An action colour never carries a status or an error. The ratio is the words on the fill, measured."
    >
      <div className="grid grid-cols-1 gap-ds-lg sm:grid-cols-2">
        {BRAND_ACTIONS.map((a) => {
          const verdict = aaVerdict(a.contrast);
          return (
            <div key={a.token} className="border-ds-separator overflow-hidden rounded-ds-lg border">
              <div
                className="flex min-h-24 items-center justify-center p-ds-xl"
                style={{ background: `var(${a.token})`, color: `var(${a.onToken})` }}
              >
                <span className="text-ds-callout font-semibold">{actionName(a.token)}</span>
              </div>
              <div className="border-ds-separator flex flex-col gap-ds-sm border-t p-ds-lg">
                <div className="flex flex-wrap items-center gap-ds-sm">
                  <span className="font-mono text-ds-caption-1 font-semibold">{a.contrast.toFixed(2)}:1</span>
                  <Chip tone={verdict.tone}>{verdict.label}</Chip>
                </div>
                <p className="text-ds-footnote font-semibold">{a.means}</p>
                <p className="text-ds-muted text-ds-caption-1 leading-relaxed">{a.use}</p>
                <TokenLine token={a.token} value={a.hex} />
                <TokenLine token={a.onToken} value={a.on} />
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function StatusColoursSection() {
  return (
    <Section
      title="Status colours"
      hint="One colour per colour name of the ticket status catalog, in its order: a soft fill and the words on it. Each box shows the catalog's own statuses in that colour, drawn by the kit's StatusChip, so a ticket reads the same here, in Mesita Business and in the guest app."
    >
      <div className="border-ds-separator overflow-hidden rounded-ds-lg border">
        {BRAND_STATUSES.map((s) => {
          const verdict = aaVerdict(s.contrast);
          return (
            <div
              key={s.token}
              className="border-ds-separator flex flex-col gap-ds-md border-b p-ds-lg last:border-b-0 sm:flex-row sm:items-start"
            >
              <div className="flex shrink-0 items-center gap-ds-md sm:w-48">
                <span
                  className="border-ds-separator flex h-9 w-14 shrink-0 items-center justify-center rounded-ds-lg border text-ds-caption-1 font-semibold"
                  style={{ background: `var(${s.token})`, color: `var(${s.onToken})` }}
                >
                  {s.color}
                </span>
                <span className="flex items-center gap-ds-sm font-mono text-ds-caption-2">
                  <span className="text-ds-muted">{s.contrast.toFixed(2)}:1</span>
                  <Chip tone={verdict.tone}>{verdict.label}</Chip>
                </span>
              </div>
              <div className="flex min-w-0 flex-col gap-ds-sm">
                <p className="text-ds-footnote font-semibold">{s.means}</p>
                <div className="flex flex-wrap gap-ds-sm">
                  {statusesOf(s.color).map((st) => (
                    <StatusChip key={`${st.type}-${st.key}`} type={st.type} status={st.key} />
                  ))}
                </div>
                <TokenLine token={s.token} value={s.hex} />
                <TokenLine token={s.onToken} value={s.on} />
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function GradientsSection() {
  return (
    <Section
      title="Gradients"
      hint="Both had endpoints outside sRGB and were being silently clipped, which is why the pink drifted between displays. Both are now snapped to the chroma ceiling at their lightness."
    >
      <div className="grid grid-cols-1 gap-ds-lg sm:grid-cols-2">
        <div className="border-ds-separator overflow-hidden rounded-ds-lg border">
          <div className="bg-pink-gradient h-24" />
          <p className="text-ds-muted border-ds-separator bg-ds-fill border-t px-ds-md py-ds-sm font-mono text-ds-caption-2">
            --gradient-pink · .bg-pink-gradient · .btn-primary
          </p>
        </div>
        <div className="border-ds-separator overflow-hidden rounded-ds-lg border">
          <div className="bg-brand h-24" />
          <p className="text-ds-muted border-ds-separator bg-ds-fill border-t px-ds-md py-ds-sm font-mono text-ds-caption-2">
            --gradient-brand · .bg-brand (was --gradient-peacock)
          </p>
        </div>
      </div>
    </Section>
  );
}
