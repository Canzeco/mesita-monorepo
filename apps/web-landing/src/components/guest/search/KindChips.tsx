"use client";

import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import type { KindFilter } from "./search-pins";

// THE QUICK FILTER (MESITA-8161, MESITA-8168): All, Premier and Partners, one
// row under the search field, for the list and the map together. All three
// show even while no place is Premier or a Partner (Pato, 2026-12-30: "es
// all, Premiere y Partners").

const KINDS: readonly KindFilter[] = ["all", "premier", "partner"];

export function KindChips({
  value,
  onChange,
}: {
  value: KindFilter;
  onChange: (next: KindFilter) => void;
}) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t("guest.search.kinds.label")}
      className="scrollbar-hide flex shrink-0 gap-1.5 overflow-x-auto px-4 pt-1 pb-2"
      data-search-kinds
    >
      {KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-pressed={kind === value}
          onClick={() => onChange(kind)}
          className={cn(
            "focus-visible:ring-ds-ink h-9 shrink-0 cursor-pointer rounded-full px-3 text-[13px] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset",
            kind === value
              ? "bg-ds-ink text-ds-on-dark"
              : "bg-ds-fill text-ds-ink",
          )}
        >
          {t(`guest.search.kinds.${kind}`)}
        </button>
      ))}
    </div>
  );
}
