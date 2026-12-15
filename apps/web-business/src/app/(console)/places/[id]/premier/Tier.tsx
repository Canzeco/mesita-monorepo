"use client";

import { CARD_TITLE_CLASS } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

export function CurrentMark({ dark = false }: { dark?: boolean }) {
  const t = useT();
  return (
    <span
      className={cn(
        "flex h-12 w-full items-center justify-center rounded-full text-sm font-semibold",
        dark ? "bg-white/10 text-neutral-200" : "bg-muted text-muted-foreground",
      )}
    >
      {t("premier.currentPlan")}
    </span>
  );
}

/** One plan's card: the name, the price large, what it gives. Free is the
 *  white card; Premier is `dark` (#141414) with a gold button. */
export function Tier({
  name,
  flag,
  blurb,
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
  blurb: string;
  amount: string;
  was?: string | null;
  period: string;
  note: string;
  features: [string, boolean][];
  /** "20% off with your saved code" (MESITA-6554), while the saved code applies. */
  codeLine?: string | null;
  dark?: boolean;
  cta: React.ReactNode;
}) {
  const t = useT();
  const muted = dark ? "text-neutral-400" : "text-muted-foreground";
  return (
    <li
      className={cn(
        "relative flex flex-col gap-4.5 rounded-2xl border p-5 sm:p-7",
        dark ? "border-[#141414] bg-[#141414] text-neutral-50" : "border-border bg-card",
      )}
    >
      {flag ? (
        <span className="absolute -top-3 left-6 rounded-full border border-neutral-950 bg-[#E9C46A] px-3 py-1 text-xs font-semibold text-neutral-950">
          {flag}
        </span>
      ) : null}
      <div>
        <p className={CARD_TITLE_CLASS}>{name}</p>
        <p className={cn("text-sm", muted)}>{blurb}</p>
      </div>
      <div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-[2.75rem] leading-tight font-semibold tabular-nums">{amount}</span>
          {was ? <span className={cn("text-sm tabular-nums line-through", muted)}>{was}</span> : null}
          <span className={cn("text-sm", muted)}>{period}</span>
        </p>
        <p className={cn("mt-1 text-sm", muted)}>{note}</p>
        {codeLine ? (
          <p className={cn("mt-1 text-sm font-medium", dark ? "[color:#7BD88F]" : "text-status-green-foreground")}>{codeLine}</p>
        ) : null}
      </div>
      {/* An empty slot keeps the checklists level across the three cards. */}
      <div className="lg:min-h-12">{cta}</div>
      <ul className={cn("flex flex-col gap-2.5 border-t pt-5 text-sm", dark ? "border-white/10" : "border-border")}>
        {features.map(([key, on]) => (
          <li key={key} className={cn("flex items-start gap-2.5", !on && muted)}>
            <span
              aria-hidden
              className={cn(
                "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold",
                !on ? "bg-muted text-muted-foreground" : dark ? "bg-white/10 [color:#E9C46A]" : "bg-status-green text-status-green-foreground",
              )}
            >
              {on ? "✓" : "–"}
            </span>
            <span>{t(key)}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}
