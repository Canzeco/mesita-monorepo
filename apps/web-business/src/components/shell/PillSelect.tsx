"use client";

// The console's pill select (MESITA-6781): one native select drawn as a
// capsule. A page's sub-pages are not this: they are the header's bar
// (SubPageBar, MESITA-7676).

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** One native select drawn as a pill: the reviews' order (grey, on a card)
 *  and Activity's period, which is `tint` in the page header: the system's
 *  pink with ink words, so it reads as the control it is (Pato, 2026-12-22:
 *  "Last 30 days is hidden"). */
export function PillSelect<T extends string>({
  label,
  value,
  options,
  onPick,
  tint = false,
  busy = false,
  className,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
  tint?: boolean;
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
          "h-11 w-full cursor-pointer appearance-none rounded-ds-full border-0 py-0 pr-ds-3xl pl-ds-xl text-ds-subhead font-semibold",
          tint ? "bg-ds-tint text-ds-on-tint" : "bg-ds-fill text-ds-ink",
          FOCUS_RING_CLASS,
        )}
      >
        {options.map(([k, l]) => (
          <option key={k} value={k} className="bg-ds-paper text-ds-ink">
            {l}
          </option>
        ))}
      </select>
      <CaretDownIcon size={14} weight="bold" aria-hidden className={cn("pointer-events-none absolute right-ds-lg", tint ? "text-ds-on-tint" : "text-ds-ink")} />
    </span>
  );
}
