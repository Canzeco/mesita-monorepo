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
import { keepInSight, slideWithWheel } from "./slide-row";

// THE FILTERS (MESITA-8161, MESITA-8176): one row that scrolls sideways, for
// the list and the map together: All, Premier, Partners, then every family
// with its emoji. White chips over a phone's map; from md a circle over its
// word in the panel, black when on (Pato, MESITA-8197: "put categories in
// circle").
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
  useEffect(() => keepInSight(line.current, "[data-family-on]"), [family]);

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
        "max-md:shadow-ds-card focus-visible:ring-ds-ink md:rounded-ds-sm group relative flex h-9 shrink-0 max-md:before:absolute max-md:before:inset-x-0 max-md:before:-inset-y-1 cursor-pointer items-center gap-2 rounded-full px-4 text-ds-subhead font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset md:h-auto md:w-[84px] md:flex-col md:gap-2 md:px-0 md:py-0 md:text-ds-footnote",
        on
          ? "max-md:bg-ds-ink max-md:text-ds-on-dark max-md:focus-visible:ring-ds-pink-200 md:text-ds-ink"
          : "max-md:bg-ds-paper max-md:text-ds-ink max-md:hover:bg-ds-fill md:text-ds-muted md:hover:text-ds-ink",
      )}
    >
      {icon ? (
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
      ) : null}
      <span>{word}</span>
    </button>
  );
  const pick = (next: KindFilter) => onKind(next === kind ? "all" : next);
  return (
    <div
      ref={line}
      role="group"
      aria-label={t("guest.search.kinds.label")}
      onWheel={slideWithWheel}
      className="scrollbar-hide pointer-events-auto relative flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-14px),transparent)] px-4 py-1 md:gap-0 md:[mask-image:linear-gradient(to_right,#000_calc(100%-56px),transparent)] md:pt-3 md:pr-14 md:pb-2 md:pl-2 lg:pl-5"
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
            kind === "partner" && "text-(--ds-buy-credits)",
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
          <span aria-hidden className="text-ds-body leading-none md:text-ds-title-2">
            {emoji}
          </span>,
          t(`guest.search.families.${key}`),
          true,
        ),
      )}
    </div>
  );
}
