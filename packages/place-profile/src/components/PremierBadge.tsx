"use client";

import { cn } from "../lib/cn";
import { isPremierPlace, PREMIER_TAG } from "../premier";
import { usePlaceProfileT } from "../i18n";

// THE PREMIER MARK: the rosette right after a place's name, then the small
// word "Premier" (MESITA-6389, Pato 2026-12-08). It draws for every Premier
// place (`boost_tier` 1) and never names a level or a
// multiplier. It is the place's one mark. Display only; it is never a button.
//
// The rosette IS the classic Twitter verified badge (Pato, MESITA-2865), 20px
// after the name (MESITA-2628), in Premier's GOLD with a dark check (Pato,
// 2027-01-02, MESITA-8270). Partner wears the same seal in green.
//
// `ad` paints the seal blue (Pato, 2026-11-26, MESITA-5018); the word stays
// "Premier" either way.

/** The scalloped seal both marks wear (Premier gold, Partner green). */
const SEAL_PATH =
  "M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34Z";

/** Premier's gold. An ad slot wears the same seal in blue (MESITA-5018). */
const PREMIER_SEAL = "var(--ds-premier-gold)";
const AD_SEAL = "#1D9BF0";

/** The rosette alone, where a screen shows the mark without a place's level
 *  (Business's plan boxes, MESITA-3183). */
export function PremierRosette({
  className,
  fill = PREMIER_SEAL,
  check = "var(--ds-premier-ink)",
  decorative = false,
}: { className?: string; fill?: string; check?: string; decorative?: boolean } = {}) {
  const t = usePlaceProfileT();
  return (
    <svg
      viewBox="0 0 24 24"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : t("wordMesitaPremier")}
      aria-hidden={decorative || undefined}
      className={cn("inline-block h-5 w-5 shrink-0", className)}
    >
      {decorative ? null : <title>{t("wordMesitaPremier")}</title>}
      <path
        d={SEAL_PATH}
        fill={fill}
      />
      <path
        d="M10.54 16.2 6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77Z"
        fill={check}
      />
    </svg>
  );
}

/** PARTNER: Premier's seal in the voucher green (Pato, 2027-01-02,
 *  MESITA-8270). Always beside or inside something that says the word. */
export function PartnerRosette({ className }: { className?: string }) {
  return (
    <PremierRosette
      decorative
      className={className}
      fill="var(--ds-buy-credits)"
      check="var(--ds-on-buy-credits)"
    />
  );
}

export function PremierBadge({
  tier,
  ad = false,
  className,
  sealClassName,
}: {
  tier: number | null | undefined;
  ad?: boolean;
  className?: string;
  /** The rosette's size. Cards pin a taller seal in the corner. */
  sealClassName?: string;
}) {
  if (!isPremierPlace({ boost_tier: tier })) return null;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1", className)}
      data-premier={tier}
    >
      {/* An ad slot wears the blue seal (MESITA-5018); a Premier place that
          is not in one stays gold. Both say "Premier" (MESITA-6389). */}
      <PremierRosette decorative className={sealClassName} fill={ad ? AD_SEAL : PREMIER_SEAL} check={ad ? "var(--ds-paper)" : undefined} />
      <span className="text-ds-caption-1 font-medium text-muted-foreground">{PREMIER_TAG}</span>
    </span>
  );
}
