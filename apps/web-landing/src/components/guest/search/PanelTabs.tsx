"use client";

import { MapPin, Users } from "lucide-react";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

/** What the Guide's panel lists. */
export type PanelTab = "places" | "social";

const TABS = [
  ["places", MapPin],
  ["social", Users],
] as const;

/** PLACES | SOCIAL (MESITA-8176): the phone app's bar on a phone's sheet, two
 *  underlined words in the panel from md (MESITA-8193). */
export function PanelTabs({
  value,
  onChange,
}: {
  value: PanelTab;
  onChange: (next: PanelTab) => void;
}) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={t("guest.search.tabs.label")}
      className="bg-ds-fill md:border-ds-separator flex gap-1 rounded-full p-1 md:gap-6 md:rounded-none md:border-b md:bg-transparent md:px-5 md:py-0"
      data-panel-tabs
    >
      {TABS.map(([tab, Icon]) => (
        <button
          key={tab}
          type="button"
          aria-pressed={tab === value}
          onClick={() => onChange(tab)}
          className={cn(
            "text-ds-ink focus-visible:ring-ds-ink flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2 md:-mb-px md:flex-none md:rounded-none md:border-b-2 md:px-0",
            tab === value
              ? "bg-ds-paper shadow-ds-segment md:border-ds-ink md:bg-transparent md:shadow-none"
              : "md:text-ds-muted md:hover:text-ds-ink md:border-transparent",
          )}
        >
          <Icon
            aria-hidden
            className="size-4 shrink-0 md:hidden"
            strokeWidth={2.2}
          />
          <span className="truncate">{t(`guest.search.tabs.${tab}`)}</span>
        </button>
      ))}
    </div>
  );
}
