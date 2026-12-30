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

/** PLACES | SOCIAL at the panel's top (MESITA-8176), the phone app's bar. */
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
      className="bg-ds-fill flex gap-1 rounded-full p-1"
      data-panel-tabs
    >
      {TABS.map(([tab, Icon]) => (
        <button
          key={tab}
          type="button"
          aria-pressed={tab === value}
          onClick={() => onChange(tab)}
          className={cn(
            "text-ds-ink focus-visible:ring-ds-ink flex h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-3 text-[15px] leading-5 font-semibold outline-none focus-visible:ring-2",
            tab === value && "bg-ds-paper shadow-ds-segment",
          )}
        >
          <Icon aria-hidden className="size-4 shrink-0" strokeWidth={2.2} />
          <span className="truncate">{t(`guest.search.tabs.${tab}`)}</span>
        </button>
      ))}
    </div>
  );
}
