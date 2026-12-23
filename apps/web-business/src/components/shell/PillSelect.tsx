"use client";

// The console's pill select (MESITA-6781): one native select drawn as a
// capsule. A page's sub-pages are not this: they are the header's bar
// (SubPageBar, MESITA-7676).

import { CalendarBlankIcon, CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** One native select drawn as a pill: the reviews' order (grey, on a card)
 *  and Activity's period, which is `header` in the page header: the shape and
 *  grey of the header's buttons (HEADER_CONTROL_CLASS, MESITA-7763), with a
 *  calendar before its word so it is found (Pato, 2026-12-22: "Last 30 days
 *  is hidden"). */
export function PillSelect<T extends string>({
  label,
  value,
  options,
  onPick,
  header = false,
  busy = false,
  className,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
  header?: boolean;
  busy?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("relative flex items-center", busy && "opacity-70", className)}>
      {header ? <CalendarBlankIcon size={18} aria-hidden className="text-ds-on-dark pointer-events-none absolute left-ds-lg" /> : null}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onPick(e.target.value as T)}
        className={cn(
          "h-11 w-full cursor-pointer appearance-none border-0 py-0 text-ds-subhead font-semibold",
          // The header's paddings clear the icon (16 + 18 + 8) and the caret (8 + 14 + 16).
          header ? "rounded-ds-md bg-white/12 pr-[38px] pl-[42px] text-ds-on-dark transition-colors hover:bg-white/20" : "rounded-ds-full bg-ds-fill pr-ds-3xl pl-ds-xl text-ds-ink",
          FOCUS_RING_CLASS,
        )}
      >
        {options.map(([k, l]) => (
          <option key={k} value={k} className="bg-ds-paper text-ds-ink">
            {l}
          </option>
        ))}
      </select>
      <CaretDownIcon size={14} weight="bold" aria-hidden className={cn("pointer-events-none absolute right-ds-lg", header ? "text-ds-on-dark" : "text-ds-ink")} />
    </span>
  );
}
