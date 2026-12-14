"use client";

// The console's pill row and pill select (MESITA-6781). Activity's own pill
// strip is gone (MESITA-6846: each Activity page is its own menu row); Profile's
// sections and the period picker still draw with these.

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** A row of pills on one white capsule; below `md` a PillSelect stands in. */
export const PILL_ROW_CLASS = "scrollbar-none border-border bg-card hidden min-w-0 gap-0.5 overflow-x-auto rounded-full border p-1 md:flex";
export const pillClass = (on: boolean) =>
  cn(
    "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors",
    on ? "bg-foreground text-paper" : "text-foreground/80 hover:bg-muted",
    FOCUS_RING_CLASS,
    "focus-visible:ring-inset focus-visible:ring-offset-0",
  );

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
