import { Chip, type ChipTone, PageContainer, PageHeader, SectionCard, StatusChip } from "@/components/admin-ui";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { MesitaLogo } from "@/components/brand/MesitaLogo";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { MesitaWordmark } from "@/components/brand/MesitaWordmark";
import {
  BRAND_ACTIONS,
  BRAND_BETA_TAG,
  BRAND_GEOMETRY,
  BRAND_PINK_RAMP,
  BRAND_ROLES,
  BRAND_STATUSES,
  BRAND_TYPE,
  BRAND_TYPE_SCALE,
  BRAND_TYPE_WEIGHTS,
} from "@/components/brand/brand-data";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { TICKET_TYPES, ticketStatuses, type TicketType } from "@mesita/place-profile/lib/ticket-catalog";
import glossary from "../../../../../../assets/i18n/glossary.json";

// The live brand reference, and the guidelines page every design-pass session
// reads first. Everything here renders from the SAME tokens and components the
// products use — the swatches are the shipped ramp and the generated
// --action-*, --status-* and --type-* tokens, the logos and the Beta tag are
// the shipped components, the status boxes are the kit's StatusChip over the
// ticket catalog, the Spanglish words are assets/i18n/glossary.json — so this
// page cannot quietly disagree with what ships. No colour, size or font is
// typed here: each reads a token by the name brand-data.ts gives it. Authored
// source: assets/brand/brand.json; the guide in prose is Notion Docs › Design.
// Both regenerate via `deno task sync-brand`.

export const metadata = { title: "Brand · Mesita Admin" };

/** One brand section: the kit card, its hint as the subtitle. */
function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <SectionCard title={title} subtitle={hint}>
      <div className="mt-5">{children}</div>
    </SectionCard>
  );
}

/** WCAG verdict for words over a fill: AA = done (success), AA large = partial (warning). */
function aaVerdict(ratio: number): { label: string; tone: ChipTone } {
  if (ratio >= 4.5) return { label: "AA", tone: "success" };
  if (ratio >= 3) return { label: "AA large", tone: "warning" };
  return { label: "decorative", tone: "neutral" };
}

function Card({
  label,
  dark,
  children,
}: {
  label: string;
  dark?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border overflow-hidden rounded-xl border">
      <div
        className={`flex min-h-[132px] items-center justify-center p-6 ${
          dark ? "bg-brand" : "bg-card"
        }`}
      >
        {children}
      </div>
      <p className="text-muted-foreground border-border bg-muted/40 border-t px-3 py-2 font-mono type-label break-words">
        {label}
      </p>
    </div>
  );
}

/** A "do not" example: the shipped component, misused on purpose. */
function Misuse({
  rule,
  pink,
  children,
}: {
  rule: string;
  pink?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="border-border overflow-hidden rounded-xl border">
      <div
        className={`flex min-h-[132px] items-center justify-center overflow-hidden p-6 ${
          pink ? "bg-pink-gradient" : "bg-card"
        }`}
      >
        {children}
      </div>
      <p className="border-border bg-muted/40 flex items-start gap-2 border-t px-3 py-2 type-body">
        <Chip tone="danger" className="shrink-0">
          Don&apos;t
        </Chip>
        <span className="text-muted-foreground min-w-0">{rule}</span>
      </p>
    </div>
  );
}

/** A token name and its value, in the mono caption style of this page. */
function TokenLine({ token, value }: { token: string; value: string }) {
  return (
    <p className="text-muted-foreground font-mono type-label break-all">
      {token} · {value}
    </p>
  );
}

// The action colours carry no display name in brand.json; their names are
// glossary.json's actionNames, keyed by the action's brand.json key, as the
// product nouns below are its productNouns (MESITA-5902): one file, which a
// glossary-only commit rebuilds Admin for (apps/web-admin/vercel.json).
const ACTION_NAMES: Record<string, string> = glossary.actionNames;
const actionName = (token: string) => ACTION_NAMES[token.replace(/^--action-/, "")] ?? token;

/** Every catalog status drawn in one colour, once per label, with the ticket type that holds it. */
function statusesOf(color: string): { type: TicketType; key: string; label: string }[] {
  const seen = new Set<string>();
  const out: { type: TicketType; key: string; label: string }[] = [];
  for (const type of TICKET_TYPES) {
    for (const s of ticketStatuses(type)) {
      if (s.color !== color || seen.has(s.label)) continue;
      seen.add(s.label);
      out.push({ type, key: s.key, label: s.label });
    }
  }
  return out;
}

const WORDMARK_STEP = BRAND_TYPE_SCALE.find((s) => s.step === "3xl") ?? BRAND_TYPE_SCALE[0];
const SMALL_STEP = BRAND_TYPE_SCALE.find((s) => s.step === "sm") ?? BRAND_TYPE_SCALE[0];
const BOLD = BRAND_TYPE_WEIGHTS.find((w) => w.name === "bold") ?? BRAND_TYPE_WEIGHTS[0];

/** The ramp step a role points at ("pink.600" → the 600 row), from brand-data. */
function rampStepOf(token: string) {
  const ref = BRAND_ROLES.find((r) => r.token === token)?.ref ?? "";
  const step = Number(ref.replace(/^pink\./, ""));
  return BRAND_PINK_RAMP.find((s) => s.step === step) ?? null;
}
const PINK_STEP = rampStepOf("--brand-pink");
const PINK_TEXT_STEP = rampStepOf("--brand-pink-text");

/** The word Mesita set as type with its Beta tag, as the products write their name. */
function WrittenWordmarkWithTag({ sizeToken }: { sizeToken: string }) {
  return (
    <span
      className="inline-flex items-center whitespace-nowrap"
      style={{
        fontFamily: `var(${BRAND_TYPE.wordmark.token})`,
        fontSize: `var(${sizeToken})`,
        fontWeight: `var(${BOLD.token})`,
        lineHeight: 1,
      }}
    >
      Mesita
      <MesitaBetaTag />
    </span>
  );
}

// How Mesita writes. Each line is a rule an agent copies, with where it is
// enforced. The amounts are drawn by the one money formatter every screen uses.
const VOICE: { rule: string; detail: string }[] = [
  {
    rule: "English is the base.",
    detail:
      "Every string is written in English first. Spanish and Brazilian Portuguese are made from the English catalog and the glossary, and a person reviews them.",
  },
  {
    rule: "Spanglish by design.",
    detail:
      "Navigation, buttons, product names and every ticket status stay in English in every language. Only explanations and longer text are translated. The words below never change; `deno task check-glossary` holds every catalog to them.",
  },
  {
    rule: "Every amount carries its currency.",
    detail: `${moneyLabel(100000, "MXN")} or ${moneyLabel(100000, "USD")}, never a bare $1,000: the currency first, and a whole amount has no cents. Write it with moneyLabel, in the UI, in notifications, in logs and in exports.`,
  },
  {
    rule: "Mesita is a Beta.",
    detail:
      "The word is Beta: never alpha, never BETA, and the tag says it once per screen beside the wordmark.",
  },
  {
    rule: "The product nouns are spelled one way.",
    detail:
      "Capitals included, as below. If a word is not in Docs › Vocabulary, it is not a Mesita word.",
  },
];

const PRODUCT_NOUNS: readonly string[] = glossary.productNouns;

export default function BrandPage() {
  return (
    <PageContainer className="flex flex-col gap-6 sm:gap-8">
      <PageHeader
        title="Brand"
        description="The Mesita brand as it actually ships, and the reference every design pass reads first. Every swatch, size and logo on this page is rendered from the generated tokens and components, so if this page looks wrong, the product looks wrong. Edit assets/brand/brand.json, then run `deno task sync-brand`."
      />

      <Section
        title="Lockups"
        hint="Horizontal is the default — headers, nav, email. Stacked is for splash, auth panes, share cards, and print. Size by height; colour by text colour."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card label='<MesitaLogo variant="horizontal" />'>
            <MesitaLogo
              variant="horizontal"
              className="text-primary h-9 w-auto"
            />
          </Card>
          <Card label='variant="horizontal" · on --gradient-brand' dark>
            <MesitaLogo
              variant="horizontal"
              className="h-9 w-auto text-white"
            />
          </Card>
          <Card label='<MesitaLogo variant="stacked" />'>
            <MesitaLogo variant="stacked" className="text-primary h-24 w-auto" />
          </Card>
          <Card label='variant="stacked" · on --gradient-brand' dark>
            <MesitaLogo variant="stacked" className="h-24 w-auto text-white" />
          </Card>
        </div>
      </Section>

      <Section
        title="Mark and wordmark"
        hint={`The flame alone carries the brand wherever the name is already on screen. Its area centroid sits at ${Math.round(
          BRAND_GEOMETRY.markOpticalCenterPct * 1000,
        ) / 10}% of its height — bottom-heavy — which is what the horizontal lockup aligns to, not the middle of its box.`}
      >
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Card label="<MesitaMark /> 64px">
            <MesitaMark className="text-primary h-16 w-16" />
          </Card>
          <Card label="24px · 16px (min)">
            <div className="flex items-end gap-3">
              <MesitaMark className="text-primary h-6 w-6" />
              <MesitaMark className="text-primary h-4 w-4" />
            </div>
          </Card>
          <Card label="mark-badge.svg · iOS, OG">
            <span className="bg-pink-gradient flex h-16 w-16 items-center justify-center rounded-[22%]">
              <MesitaMark className="h-[62%] w-[62%] text-white" />
            </span>
          </Card>
          <Card label="<MesitaWordmark />">
            <MesitaWordmark className="text-primary h-6 w-auto" />
          </Card>
        </div>
      </Section>

      <Section title="Beta tag" hint={BRAND_BETA_TAG.use}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card label={`<MesitaBetaTag /> · ${WORDMARK_STEP.token}`}>
            <span className="text-primary">
              <WrittenWordmarkWithTag sizeToken={WORDMARK_STEP.token} />
            </span>
          </Card>
          <Card label="on --gradient-brand · the wordmark's colour" dark>
            <span className="text-white">
              <WrittenWordmarkWithTag sizeToken={WORDMARK_STEP.token} />
            </span>
          </Card>
          <Card label={`${SMALL_STEP.token} · the tag holds at ${BRAND_BETA_TAG.floorPx}px`}>
            <span className="text-foreground">
              <WrittenWordmarkWithTag sizeToken={SMALL_STEP.token} />
            </span>
          </Card>
        </div>
        <ul className="text-muted-foreground mt-4 grid grid-cols-1 gap-2 type-body leading-relaxed sm:grid-cols-2">
          <li className="border-border rounded-xl border px-3.5 py-2.5">
            The word {BRAND_BETA_TAG.text} in {BRAND_BETA_TAG.family} ({BRAND_BETA_TAG.weight}),{" "}
            {BRAND_BETA_TAG.sizeOfWrittenWordmark} of the written word&apos;s size, never under{" "}
            {BRAND_BETA_TAG.floorPx}px. The pill is {BRAND_BETA_TAG.pill.height} high with a{" "}
            {BRAND_BETA_TAG.pill.stroke} line, {BRAND_BETA_TAG.gap} away from the word, all in the
            tag&apos;s own size.
          </li>
          <li className="border-border rounded-xl border px-3.5 py-2.5">
            {BRAND_BETA_TAG.clearSpace}
          </li>
          <li className="border-border rounded-xl border px-3.5 py-2.5">
            Only the {BRAND_BETA_TAG.lockups.join(" and the ")} lockups take it. Drawn files:
            wordmark-beta-*.svg (min {BRAND_BETA_TAG.minSize.wordmarkPx}px wide) and
            logo-horizontal-beta-*.svg (min {BRAND_BETA_TAG.minSize.horizontalPx}px wide); under
            those, use the component.
          </li>
          <li className="border-border rounded-xl border px-3.5 py-2.5">
            The tag takes the wordmark&apos;s colour, word and pill: never a fill, an action or a
            status colour.
          </li>
        </ul>
      </Section>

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

      <Section
        title="Rules"
        hint={`Clear space: keep ${BRAND_GEOMETRY.clearSpace}× the mark's width free on every side. Minimum sizes: horizontal ${BRAND_GEOMETRY.minSize.horizontalPx}px wide, stacked ${BRAND_GEOMETRY.minSize.stackedPx}px, bare mark ${BRAND_GEOMETRY.minSize.markPx}px.`}
      >
        <ul className="text-muted-foreground grid grid-cols-1 gap-2 type-body leading-relaxed sm:grid-cols-2">
          {[
            "Don't rebuild the wordmark as live text — it's outlines so it can't reflow when Fraunces fails to load.",
            "Don't colour the mark and wordmark differently from each other.",
            "Don't put the pink logo on a pink surface — use the white one.",
            "Don't rotate, skew, shadow, outline, or squash it.",
            "Don't set the flame in a circle — the badge is a rounded square; a circle crops the wisps.",
            "Don't use an emoji as the logo. 🦚 and 🌲 shipped as the brand mark across four apps until this system replaced them.",
          ].map((rule) => (
            <li
              key={rule}
              className="border-border rounded-xl border px-3.5 py-2.5"
            >
              {rule}
            </li>
          ))}
        </ul>
      </Section>

      <Section
        title="Logo misuse"
        hint="The rules above, drawn with the shipped components so the mistake is recognisable on sight."
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Misuse rule="Rotate or skew it.">
            <MesitaLogo variant="horizontal" className="text-primary h-9 w-auto -rotate-12" />
          </Misuse>
          <Misuse rule="Squash or stretch it.">
            <MesitaLogo variant="horizontal" className="text-primary h-9 w-auto scale-y-50" />
          </Misuse>
          <Misuse rule="Put the pink logo on a pink surface: use the white one." pink>
            <MesitaLogo variant="horizontal" className="text-primary h-9 w-auto" />
          </Misuse>
          <Misuse rule="Colour the mark and the wordmark differently.">
            <span className="flex items-end gap-2">
              <MesitaMark className="text-primary h-9 w-9" />
              <MesitaWordmark className="text-foreground h-6 w-auto" />
            </span>
          </Misuse>
          <Misuse rule="Set the flame in a circle: the badge is a rounded square, and a circle crops the wisps.">
            <span className="bg-pink-gradient flex h-16 w-16 items-center justify-center overflow-hidden rounded-full">
              <MesitaMark className="h-full w-full text-white" />
            </span>
          </Misuse>
          <Misuse rule="Rebuild the wordmark as live text: it is outlines, so it cannot reflow.">
            <span className="font-display text-primary text-3xl font-semibold">mesita.</span>
          </Misuse>
        </div>
      </Section>

      <Section
        title="Voice"
        hint="How Mesita writes. These are the rules an agent copies into every screen, notification and email."
      >
        <ul className="grid grid-cols-1 gap-2">
          {VOICE.map((v) => (
            <li key={v.rule} className="border-border rounded-xl border px-3.5 py-2.5 type-body leading-relaxed">
              <span className="font-semibold">{v.rule}</span>{" "}
              <span className="text-muted-foreground">{v.detail}</span>
            </li>
          ))}
        </ul>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="border-border rounded-xl border p-4">
            <p className="type-body font-semibold">Words that stay in English</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {glossary.terms.map((t) => (
                <Chip key={t}>{t}</Chip>
              ))}
            </div>
            <p className="text-muted-foreground mt-2 font-mono type-label">
              assets/i18n/glossary.json · and every ticket status
            </p>
          </div>
          <div className="border-border rounded-xl border p-4">
            <p className="type-body font-semibold">The product nouns</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRODUCT_NOUNS.map((n) => (
                <Chip key={n}>{n}</Chip>
              ))}
            </div>
            <p className="text-muted-foreground mt-2 font-mono type-label">assets/i18n/glossary.json · Docs › Vocabulary</p>
          </div>
        </div>
      </Section>
    </PageContainer>
  );
}
