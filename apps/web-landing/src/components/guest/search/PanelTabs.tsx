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

/** PLACES | SOCIAL (MESITA-8176): the phone app's bar on a phone's sheet; from
 *  md the panel's top, half each, a line under the one on (MESITA-8194). */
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
      className="bg-ds-fill md:border-ds-separator flex gap-1 rounded-full p-1 md:gap-0 md:rounded-none md:border-b md:bg-transparent md:p-0"
      data-panel-tabs
    >
      {TABS.map(([tab, Icon]) => (
        <button
          key={tab}
          type="button"
          aria-pressed={tab === value}
          onClick={() => onChange(tab)}
          className={cn(
            "text-ds-ink focus-visible:ring-ds-ink flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset md:-mb-px md:h-14 md:rounded-none md:border-b-3 md:text-[17px]",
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
