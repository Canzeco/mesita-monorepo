"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { CreditCard } from "lucide-react";
import { PremierRosette } from "@mesita/place-profile";

import { useT } from "@/i18n/useT";
import type { FamilyKey } from "@/lib/place-families";
import { FILTERABLE_PLACE_FAMILIES } from "@/lib/place-families";
import { useCapabilities } from "@/lib/use-capabilities";
import { toggleMapFamily } from "@/lib/use-map-filters";
import { cn } from "@/lib/utils";

import type { KindFilter } from "./search-pins";

// THE FILTERS (MESITA-8161, MESITA-8176): one row over the map's top that
// scrolls sideways, for the list and the map together: All, Premier,
// Partners, then every family with its emoji.
//
// HOW THEY COMBINE: one of Premier and Partners, and one family, at a time;
// both on asks for both (a Partner that serves coffee). The lit chip again
// lets it go, and All clears everything. All three of the first show even
// while no place is one (Pato, 2026-12-30: "es all, Premiere y Partners"). A
// product switched off in Capabilities has no chip.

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
  const caps = useCapabilities();
  const line = useRef<HTMLDivElement>(null);
  // A family kept from before the reload may sit far along the row.
  useEffect(() => {
    const el = line.current;
    const on = el?.querySelector<HTMLElement>("[data-family-on]");
    if (!el || !on) return;
    const from = on.offsetLeft - el.scrollLeft;
    if (from < 0 || from + on.offsetWidth > el.clientWidth)
      el.scrollLeft =
        on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2;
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
        "shadow-ds-card focus-visible:ring-ds-ink flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-[15px] leading-5 font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset",
        on
          ? "bg-ds-ink text-ds-on-dark focus-visible:ring-ds-pink-200"
          : "bg-ds-paper text-ds-ink hover:bg-ds-fill",
      )}
    >
      {icon}
      {word}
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
      className="scrollbar-hide pointer-events-auto relative flex min-w-0 flex-1 gap-2 overflow-x-auto overscroll-x-contain [mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-14px),transparent)] px-4 py-1"
      data-guide-filters
    >
      {chip(
        "all",
        kind === "all" && !family,
        onAll,
        null,
        t("guest.search.kinds.all"),
      )}
      {caps.premier
        ? chip(
            "premier",
            kind === "premier",
            () => pick("premier"),
            <PremierRosette
              decorative
              className="size-[18px]"
              fill="var(--ds-tint)"
            />,
            t("guest.search.kinds.premier"),
          )
        : null}
      {caps.payments
        ? chip(
            "partner",
            kind === "partner",
            () => pick("partner"),
            <CreditCard
              aria-hidden
              className={cn(
                "size-[18px]",
                kind === "partner"
                  ? "text-(--ds-buy-credits)"
                  : "text-ds-positive",
              )}
              strokeWidth={2.4}
            />,
            t("guest.search.kinds.partner"),
          )
        : null}
      {FILTERABLE_PLACE_FAMILIES.map(({ key, emoji }) =>
        chip(
          key,
          family === key,
          () => toggleMapFamily(key),
          <span aria-hidden className="text-[18px] leading-none">
            {emoji}
          </span>,
          t(`guest.search.families.${key}`),
          true,
        ),
      )}
    </div>
  );
}
