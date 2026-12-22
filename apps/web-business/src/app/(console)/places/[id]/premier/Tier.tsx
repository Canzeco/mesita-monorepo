"use client";

import { CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { CARD_TITLE_CLASS } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

export function CurrentMark({ dark = false }: { dark?: boolean }) {
  const t = useT();
  return (
    <span
      className={cn(
        "flex h-12 w-full items-center justify-center rounded-full text-ds-subhead font-semibold",
        dark ? "bg-ds-on-dark/10 text-ds-on-dark-muted" : "bg-muted text-muted-foreground",
      )}
    >
      {t("premier.currentPlan")}
    </span>
  );
}

/** Premier's Rewards perk (Pato, 2026-12-22, MESITA-7711): the place's Rewards
 *  card loses its "Powered by Mesita" line. Drawn only while
 *  `capabilities.rewards` is on. */
export const REWARDS_PERK = "premier.feat.pro.3";

/** The perks that are one line, with no sentence under them. */
const LEAD_ONLY: ReadonlySet<string> = new Set([REWARDS_PERK]);

/** One plan's card: the name, the price large, its button, what it gives.
 *  Free is the white card; Premier is `dark` (#141414) with a gold button. It
 *  takes four rows of the plans' grid, so two cards side by side line up. */
export function Tier({
  name,
  flag,
  amount,
  was,
  period,
  note,
  features,
  codeLine,
  dark = false,
  cta,
}: {
  name: string;
  flag?: string | null;
  amount: string;
  was?: string | null;
  period: string;
  note?: string | null;
  features: string[];
  /** "20% off with your saved code" (MESITA-6554), while the saved code applies. */
  codeLine?: string | null;
  dark?: boolean;
  cta: React.ReactNode;
}) {
  const t = useT();
  const muted = dark ? "text-ds-on-dark-muted" : "text-muted-foreground";
  return (
    <li
      className={cn(
        "relative row-span-4 grid grid-rows-subgrid gap-y-5 rounded-2xl border p-5 sm:p-8",
        dark ? "border-ds-premier-ink bg-ds-premier-ink text-ds-on-dark" : "border-border bg-card",
      )}
    >
      {flag ? (
        <span className="absolute -top-3 left-6 rounded-full border border-ds-premier-ink bg-ds-premier-gold px-3 py-1 text-ds-caption-1 font-semibold text-ds-premier-ink">
          {flag}
        </span>
      ) : null}
      <p className={CARD_TITLE_CLASS}>{name}</p>
      <div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-ds-money-large leading-tight font-semibold tabular-nums">{amount}</span>
          {was ? <span className={cn("text-ds-subhead tabular-nums line-through", muted)}>{was}</span> : null}
          <span className={cn("text-ds-subhead", muted)}>{period}</span>
        </p>
        {note ? <p className={cn("mt-1 text-ds-subhead", muted)}>{note}</p> : null}
        {codeLine ? (
          <p className={cn("mt-1 text-ds-subhead font-medium", dark ? "text-ds-buy-credits" : "text-status-green-foreground")}>{codeLine}</p>
        ) : null}
      </div>
      <div>{cta}</div>
      <ul className={cn("flex flex-col gap-4 border-t pt-5", dark ? "border-ds-on-dark/10" : "border-border")}>
        {features.map((key) => (
          <li key={key} className="flex items-start gap-3">
            <CheckIcon
              size={16}
              weight="bold"
              aria-hidden
              className={cn("mt-1 shrink-0", dark ? "text-ds-premier-gold" : "text-status-green-foreground")}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-ds-callout font-semibold">{t(key)}</span>
              {LEAD_ONLY.has(key) ? null : <span className={cn("text-ds-subhead", muted)}>{t(key.replace("premier.feat.", "premier.featSay."))}</span>}
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
