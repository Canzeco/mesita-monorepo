"use client";

// The console's pill row and pill select (MESITA-6781): Profile's sections,
// Activity's sub-pages (ActivityTabs, MESITA-7147) and the period picker draw
// with these.

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** A page's tabs: the system's SegmentedControl (MESITA-7626), a grey track
 *  with a white lit segment; below `md` a PillSelect stands in. */
export const PILL_ROW_CLASS = "scrollbar-none bg-ds-fill hidden min-w-0 gap-0.5 overflow-x-auto rounded-ds-sm p-0.5 md:flex";

/** Activity's page tabs (MESITA-7634, Pato 2026-12-21: the pill row "look
 *  like shit"): words on the page, no track, no boxes, one hairline under the
 *  row. The open one is ink with a 2px ink underline (an inset shadow, so a
 *  scrolling row never clips it); the rest muted. Eight page links are
 *  navigation, not a 2–4 choice SegmentedControl. */
export const TAB_ROW_CLASS = "scrollbar-none relative flex min-w-0 gap-ds-xl overflow-x-auto";
export const tabClass = (on: boolean) =>
  cn(
    "inline-flex h-11 shrink-0 items-center whitespace-nowrap text-ds-subhead font-semibold transition-colors",
    on ? "text-ds-ink shadow-[inset_0_-2px_0_var(--ds-ink)]" : "text-ds-muted hover:text-ds-ink",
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
          "h-11 w-full cursor-pointer appearance-none rounded-ds-full border-0 py-0 pr-ds-3xl pl-ds-xl text-ds-subhead font-semibold",
          dark ? "bg-ds-ink text-ds-on-dark" : "bg-ds-fill text-ds-ink",
          FOCUS_RING_CLASS,
        )}
      >
        {options.map(([k, l]) => (
          <option key={k} value={k} className="bg-ds-paper text-ds-ink">
            {l}
          </option>
        ))}
      </select>
      <CaretDownIcon size={14} weight="bold" aria-hidden className={cn("pointer-events-none absolute right-ds-lg", dark ? "text-ds-on-dark" : "text-ds-ink")} />
    </span>
  );
}
