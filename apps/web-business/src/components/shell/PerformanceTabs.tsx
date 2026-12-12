"use client";

// Performance's pills (MESITA-6781, Pato's canvas 2026-12-11; a strip of
// loose tabs since MESITA-6731). The old Monitor pages keep their own
// addresses; one menu row lights on all of them and this row moves between
// them, with the page's period at its end (PeriodPicker portals into
// PERIOD_SLOT_ID). Below `md` the pills are one black select beside it. Bids
// only with its flag (MESITA-6544). Until payments are on, the money pages
// wear a lock (MESITA-6729) and open the "Set up payments" panel.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CaretDownIcon, LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { usePlaceTab, usePlaceTabFlags } from "@/lib/place-tab";
import { PAYMENTS_LOCKED_TABS, placeTabHref, type PlaceTab } from "@/lib/routes";
import { usePaymentsLocked } from "@/lib/shell-place";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { PERIOD_SLOT_ID } from "./HeaderActions";
import { PLACE_TAB_META } from "./place-tab-meta";

const STRIP: readonly PlaceTab[] = ["customers", "views", "visits", "vouchers", "past-bids", "gifts", "payouts"];

/** A row of pills on one white capsule; below `md` a PillSelect stands in. */
export const PILL_ROW_CLASS = "scrollbar-none border-border bg-card hidden min-w-0 gap-0.5 overflow-x-auto rounded-full border p-1 md:flex";
export const pillClass = (on: boolean) =>
  cn(
    "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors",
    on ? "bg-foreground text-paper" : "text-foreground/80 hover:bg-muted",
    FOCUS_RING_CLASS,
    "focus-visible:ring-inset focus-visible:ring-offset-0",
  );

export function PerformanceTabs({ placeId }: { placeId: string }) {
  const router = useRouter();
  const tab = usePlaceTab();
  const flags = usePlaceTabFlags();
  const tabs = STRIP.filter((k) => k !== "past-bids" || flags.bids);
  const locked = usePaymentsLocked(placeId);
  return (
    <div className="mb-4 flex items-center justify-between gap-2.5 sm:mb-6 md:gap-6">
      <nav
        aria-label="Performance"
        className={PILL_ROW_CLASS}
      >
        {tabs.map((k) => {
          const on = k === tab;
          const lock = locked && PAYMENTS_LOCKED_TABS.includes(k);
          return (
            <Link
              key={k}
              href={placeTabHref(placeId, k)}
              aria-current={on ? "page" : undefined}
              className={pillClass(on)}
            >
              {lock ? <LockSimpleIcon size={14} weight="bold" aria-label="Locked" /> : null}
              {PLACE_TAB_META[k].label}
            </Link>
          );
        })}
      </nav>
      <PillSelect
        dark
        label="Page"
        className="flex-1 md:hidden"
        value={tab ?? "customers"}
        // Card payments has no pill; its select still names it.
        options={(tab && !tabs.includes(tab) ? [...tabs, tab] : tabs).map((k) => [k, PLACE_TAB_META[k].label])}
        onPick={(k) => router.push(placeTabHref(placeId, k))}
      />
      <div id={PERIOD_SLOT_ID} className="flex-1 empty:hidden md:flex-none" />
    </div>
  );
}

/** One native select drawn as a pill: the page picker on a phone, the period,
 *  and Profile's box picker on a phone. */
export function PillSelect<T extends string>({
  label,
  value,
  options,
  onPick,
  dark = false,
  busy = false,
  className,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
  dark?: boolean;
  busy?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("relative flex items-center", busy && "opacity-70", className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onPick(e.target.value as T)}
        className={cn(
          "h-12 w-full cursor-pointer appearance-none rounded-full border py-0 pr-11 pl-5 text-sm font-semibold",
          dark ? "bg-foreground border-foreground text-paper" : "border-border bg-card text-foreground",
          FOCUS_RING_CLASS,
        )}
      >
        {options.map(([k, l]) => (
          <option key={k} value={k} className="bg-card text-foreground">
            {l}
          </option>
        ))}
      </select>
      <CaretDownIcon size={14} weight="bold" aria-hidden className={cn("pointer-events-none absolute right-4.5", dark ? "text-paper" : "text-foreground")} />
    </span>
  );
}
