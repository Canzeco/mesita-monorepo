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
        "flex h-12 w-full items-center justify-center rounded-full text-sm font-semibold",
        dark ? "bg-white/10 text-neutral-200" : "bg-muted text-muted-foreground",
      )}
    >
      {t("premier.currentPlan")}
    </span>
  );
}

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
  const muted = dark ? "text-neutral-400" : "text-muted-foreground";
  return (
    <li
      className={cn(
        "relative row-span-4 grid grid-rows-subgrid gap-y-5 rounded-2xl border p-5 sm:p-7",
        dark ? "border-[#141414] bg-[#141414] text-neutral-50" : "border-border bg-card",
      )}
    >
      {flag ? (
        <span className="absolute -top-3 left-6 rounded-full border border-neutral-950 bg-[#E9C46A] px-3 py-1 text-xs font-semibold text-neutral-950">
          {flag}
        </span>
      ) : null}
      <p className={CARD_TITLE_CLASS}>{name}</p>
      <div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-[2.75rem] leading-tight font-semibold tabular-nums">{amount}</span>
          {was ? <span className={cn("text-sm tabular-nums line-through", muted)}>{was}</span> : null}
          <span className={cn("text-sm", muted)}>{period}</span>
        </p>
        {note ? <p className={cn("mt-1 text-sm", muted)}>{note}</p> : null}
        {codeLine ? (
          <p className={cn("mt-1 text-sm font-medium", dark ? "[color:#7BD88F]" : "text-status-green-foreground")}>{codeLine}</p>
        ) : null}
      </div>
      <div>{cta}</div>
      <ul className={cn("flex flex-col gap-4 border-t pt-5", dark ? "border-white/10" : "border-border")}>
        {features.map((key) => (
          <li key={key} className="flex items-start gap-2.5">
            <CheckIcon
              size={16}
              weight="bold"
              aria-hidden
              className={cn("mt-1 shrink-0", dark ? "[color:#E9C46A]" : "text-status-green-foreground")}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-base font-semibold">{t(key)}</span>
              <span className={cn("text-sm", muted)}>{t(key.replace("premier.feat.", "premier.featSay."))}</span>
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
