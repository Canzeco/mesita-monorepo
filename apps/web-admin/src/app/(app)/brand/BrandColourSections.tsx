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
      <div className="border-border overflow-hidden rounded-xl border">
        {BRAND_PINK_RAMP.map((s) => {
          const verdict = aaVerdict(s.onWhite);
          return (
            <div
              key={s.step}
              className="border-border flex items-center gap-4 border-b px-4 py-2.5 last:border-b-0"
            >
              <span
                className="border-border h-9 w-14 shrink-0 rounded-xl border"
                style={{ background: s.hex }}
              />
              <span className="w-10 shrink-0 font-mono text-xs font-semibold">
                {s.step}
              </span>
              <span className="text-muted-foreground w-20 shrink-0 font-mono type-label">
                {s.hex}
              </span>
              <span className="text-muted-foreground hidden shrink-0 font-mono type-label sm:inline">
                {s.oklch}
              </span>
              <span className="ml-auto flex shrink-0 items-center text-right font-mono type-label">
                <span className="text-muted-foreground hidden min-[400px]:inline">
                  {s.onWhite.toFixed(2)}:1
                </span>
                <Chip tone={verdict.tone} className="ml-2">
                  {verdict.label}
                </Chip>
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {BRAND_ROLES.map((r) => (
          <div key={r.token} className="border-border rounded-xl border p-4">
            <p className="font-mono text-xs font-semibold">{r.token}</p>
            {r.ref && (
              <p className="text-muted-foreground mt-0.5 font-mono type-label">
                → {r.ref}
              </p>
            )}
            <p className="text-muted-foreground mt-2 text-xs leading-relaxed">
              {r.use}
            </p>
          </div>
        ))}
      </div>

      <div className="border-border mt-4 rounded-xl border p-4">
        <p className="type-body font-semibold">The rule that bites</p>
        <p className="text-muted-foreground mt-1.5 type-body leading-relaxed">
          Mesita Pink is {PINK_STEP?.onWhite ?? "—"}:1 on white — AA for large text and UI
          components, <strong>not</strong> for body text. White on a pink
          button needs ≥16px semibold. Pink text on white at body size must
          use <code className="font-mono">--brand-pink-text</code>.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="bg-primary rounded-lg px-3 py-2 text-sm font-semibold text-white">
            Correct — 16px semibold
          </span>
          <span className="bg-primary rounded-lg px-3 py-2 type-label font-normal text-white opacity-90">
            Too small — fails AA
          </span>
          <span
            className="type-body font-medium"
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {BRAND_ACTIONS.map((a) => {
          const verdict = aaVerdict(a.contrast);
          return (
            <div key={a.token} className="border-border overflow-hidden rounded-xl border">
              <div
                className="flex min-h-24 items-center justify-center p-5"
                style={{ background: `var(${a.token})`, color: `var(${a.onToken})` }}
              >
                <span className="text-base font-semibold">{actionName(a.token)}</span>
              </div>
              <div className="border-border flex flex-col gap-2 border-t p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold">{a.contrast.toFixed(2)}:1</span>
                  <Chip tone={verdict.tone}>{verdict.label}</Chip>
                </div>
                <p className="type-body font-semibold">{a.means}</p>
                <p className="text-muted-foreground text-xs leading-relaxed">{a.use}</p>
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
      <div className="border-border overflow-hidden rounded-xl border">
        {BRAND_STATUSES.map((s) => {
          const verdict = aaVerdict(s.contrast);
          return (
            <div
              key={s.token}
              className="border-border flex flex-col gap-3 border-b p-4 last:border-b-0 sm:flex-row sm:items-start"
            >
              <div className="flex shrink-0 items-center gap-3 sm:w-48">
                <span
                  className="border-border flex h-9 w-14 shrink-0 items-center justify-center rounded-xl border text-xs font-semibold"
                  style={{ background: `var(${s.token})`, color: `var(${s.onToken})` }}
                >
                  {s.color}
                </span>
                <span className="flex items-center gap-2 font-mono type-label">
                  <span className="text-muted-foreground">{s.contrast.toFixed(2)}:1</span>
                  <Chip tone={verdict.tone}>{verdict.label}</Chip>
                </span>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <p className="type-body font-semibold">{s.means}</p>
                <div className="flex flex-wrap gap-1.5">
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
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="border-border overflow-hidden rounded-xl border">
          <div className="bg-pink-gradient h-24" />
          <p className="text-muted-foreground border-border bg-muted/40 border-t px-3 py-2 font-mono type-label">
            --gradient-pink · .bg-pink-gradient · .btn-primary
          </p>
        </div>
        <div className="border-border overflow-hidden rounded-xl border">
          <div className="bg-brand h-24" />
          <p className="text-muted-foreground border-border bg-muted/40 border-t px-3 py-2 font-mono type-label">
            --gradient-brand · .bg-brand (was --gradient-peacock)
          </p>
        </div>
      </div>
    </Section>
  );
}
