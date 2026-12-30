"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { CreditCard, LayoutGrid } from "lucide-react";
import { PremierRosette } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import type { FamilyKey } from "@/lib/place-families";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { toggleMapFamily } from "@/lib/use-map-filters";
import { cn } from "@/lib/utils";

import type { KindFilter } from "./search-pins";

// THE FILTERS (MESITA-8161, MESITA-8176): one row that scrolls sideways, for
// the list and the map together: All, Premier, Partners, then every family
// with its emoji. White chips over a phone's map; from md bare icons over
// their words in the panel, a line under the one on (MESITA-8194).
//
// HOW THEY COMBINE: one of Premier and Partners, and one family, at a time;
// both on asks for both (a Partner that serves coffee). The lit chip again
// lets it go, and All clears everything. All three of the first show even
// while no place is one (Pato, 2026-12-30: "es all, Premiere y Partners").

export function FilterChips({
  kind,
  family,
  onKind,
  onAll,
}: {
  kind: KindFilter;
  /** The family on, or null. It rides the useMapFilters store. */
  family: FamilyKey | null;
  onKind: (next: KindFilter) => void;
  onAll: () => void;
}) {
  const t = useT();
  const line = useRef<HTMLDivElement>(null);
  // A family kept from before the reload may sit far along the row.
  useEffect(() => {
    const el = line.current;
    const on = el?.querySelector<HTMLElement>("[data-family-on]");
    if (!el || !on) return;
    const from = on.offsetLeft - el.scrollLeft;
    if (from < 0 || from + on.offsetWidth > el.clientWidth)
      el.scrollLeft = on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
  }, [family]);

  const chip = (
    key: string,
    on: boolean,
    onClick: () => void,
    icon: ReactNode,
    word: string,
    isFamily = false,
  ) => (
    <button
      key={key}
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-family-on={(isFamily && on) || undefined}
      className={cn(
        "max-md:shadow-ds-card focus-visible:ring-ds-ink md:rounded-ds-sm flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-[15px] leading-5 font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset md:h-auto md:min-w-12 md:flex-col md:gap-1.5 md:px-1 md:pt-1 md:text-[13px] md:leading-[18px]",
        on
          ? "max-md:bg-ds-ink max-md:text-ds-on-dark max-md:focus-visible:ring-ds-pink-200 md:text-ds-ink"
          : "max-md:bg-ds-paper max-md:text-ds-ink max-md:hover:bg-ds-fill md:text-ds-muted md:hover:text-ds-ink",
      )}
    >
      {icon ? (
        <span
          className={cn(
            "flex items-center md:h-[26px]",
            // A phone's All is its word alone.
            key === "all" && "max-md:hidden",
          )}
        >
          {icon}
        </span>
      ) : null}
      <span
        className={cn(
          "md:border-b-2 md:pb-[3px]",
          on ? "md:border-ds-ink" : "md:border-transparent",
        )}
      >
        {word}
      </span>
    </button>
  );
  const pick = (next: KindFilter) => onKind(next === kind ? "all" : next);
  return (
    <div
      ref={line}
      role="group"
      aria-label={t("guest.search.kinds.label")}
      // A plain mouse wheel slides the row too.
      onWheel={(e) => {
        if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
      }}
      className="scrollbar-hide pointer-events-auto relative flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-14px),transparent)] px-4 py-1 md:gap-3.5 md:[mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-48px),transparent)] md:pt-3.5 md:pb-1"
      data-guide-filters
    >
      {chip(
        "all",
        kind === "all" && !family,
        onAll,
        <LayoutGrid aria-hidden className="size-[22px]" />,
        t("guest.search.kinds.all"),
      )}
      {chip(
        "premier",
        kind === "premier",
        () => pick("premier"),
        <PremierRosette
          decorative
          className="size-[18px] md:size-6"
          fill="var(--ds-tint)"
        />,
        t("guest.search.kinds.premier"),
      )}
      {chip(
        "partner",
        kind === "partner",
        () => pick("partner"),
        <CreditCard
          aria-hidden
          className={cn(
            "text-ds-positive size-[18px] md:size-6",
            kind === "partner" && "max-md:text-(--ds-buy-credits)",
          )}
          strokeWidth={2.4}
        />,
        t("guest.search.kinds.partner"),
      )}
      {FILTERABLE_PLACE_FAMILIES.map(({ key, emoji }) =>
        chip(
          key,
          family === key,
          () => toggleMapFamily(key),
          <span aria-hidden className="text-[18px] leading-none md:text-[24px]">
            {emoji}
          </span>,
          t(`guest.search.families.${key}`),
          true,
        ),
      )}
    </div>
  );
}
