// Brand › the frames every section draws in: the section card, the sample
// card, the misuse card, the token caption, the AA verdict and the written
// wordmark with its Beta tag.

import { Palette } from "lucide-react";
import { Chip, type ChipTone, SectionCard } from "@/components/admin-ui";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { BRAND_TYPE } from "@/components/brand/brand-data";
import { BOLD } from "./brand-values";

/** One brand section: the kit card, its hint as the subtitle. */
export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <SectionCard icon={<Palette />} title={title} subtitle={hint}>
      <div>{children}</div>
    </SectionCard>
  );
}

/** WCAG verdict for words over a fill: AA = done (success), AA large = partial (warning). */
export function aaVerdict(ratio: number): { label: string; tone: ChipTone } {
  if (ratio >= 4.5) return { label: "AA", tone: "success" };
  if (ratio >= 3) return { label: "AA large", tone: "warning" };
  return { label: "decorative", tone: "neutral" };
}

export function Card({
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
export function Misuse({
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
export function TokenLine({ token, value }: { token: string; value: string }) {
  return (
    <p className="text-muted-foreground font-mono type-label break-all">
      {token} · {value}
    </p>
  );
}

/** The word Mesita set as type with its Beta tag, as the products write their name. */
export function WrittenWordmarkWithTag({ sizeToken }: { sizeToken: string }) {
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
