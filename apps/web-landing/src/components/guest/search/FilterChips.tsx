"use client";

import type { ReactNode } from "react";
import { CreditCard, LayoutGrid } from "lucide-react";
import { PremierRosette } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import type { KindFilter } from "./search-pins";

// THE FILTERS (MESITA-8271): All, Premier, Partners, a third of the row each,
// for the list and the map together. White chips over a phone's map; from md a
// circle over its word in the panel, black when on (Pato, MESITA-8197). The
// lit one again goes back to All. All three show even while no place is one.
// A place's families stay in its Tags box and filter nothing here.

export function FilterChips({
  kind,
  onKind,
}: {
  kind: KindFilter;
  onKind: (next: KindFilter) => void;
}) {
  const t = useT();
  const chip = (key: KindFilter, icon: ReactNode, word: string) => {
    const on = key === kind;
    return (
      <button
        key={key}
        type="button"
        aria-pressed={on}
        onClick={() => onKind(on ? "all" : key)}
        className={cn(
          "max-md:shadow-ds-card focus-visible:ring-ds-ink md:rounded-ds-sm group text-ds-subhead md:text-ds-footnote flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-2 font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset md:h-auto md:flex-col md:gap-1.5 md:px-0 md:py-0.5",
          on
            ? "max-md:bg-ds-ink max-md:text-ds-on-dark max-md:focus-visible:ring-ds-pink-200 md:text-ds-ink"
            : "max-md:bg-ds-paper max-md:text-ds-ink max-md:hover:bg-ds-fill md:text-ds-muted md:hover:text-ds-ink",
        )}
      >
        <span
          className={cn(
            "flex items-center md:size-14 md:justify-center md:rounded-full md:transition-colors",
            on
              ? "md:bg-ds-ink md:text-ds-on-dark"
              : "md:bg-ds-fill md:text-ds-ink md:group-hover:bg-ds-separator",
            // A phone's All is its word alone.
            key === "all" && "max-md:hidden",
          )}
        >
          {icon}
        </span>
        <span>{word}</span>
      </button>
    );
  };
  return (
    <div
      role="group"
      aria-label={t("guest.search.kinds.label")}
      className="pointer-events-auto flex min-w-0 flex-1 gap-2 px-4 py-1 md:gap-0 md:px-1.5 md:pt-3 md:pb-2.5 lg:px-[18px]"
      data-guide-filters
    >
      {chip(
        "all",
        <LayoutGrid aria-hidden className="size-[22px]" />,
        t("guest.search.kinds.all"),
      )}
      {chip(
        "premier",
        <PremierRosette
          decorative
          className="size-[18px] md:size-6"
          fill="var(--ds-tint)"
        />,
        t("guest.search.kinds.premier"),
      )}
      {chip(
        "partner",
        <CreditCard
          aria-hidden
          className={cn(
            "text-ds-positive size-[18px] md:size-6",
            kind === "partner" && "text-(--ds-buy-credits)",
          )}
          strokeWidth={2.4}
        />,
        t("guest.search.kinds.partner"),
      )}
    </div>
  );
}
