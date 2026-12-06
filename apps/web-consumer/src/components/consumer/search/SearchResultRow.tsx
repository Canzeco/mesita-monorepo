"use client";

import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

// A SEARCH RESULT'S ROW (Pato, MESITA-2931: "this top bar and the other
// shit must look really similar in the sense that you can add a place
// super easily"). SearchResultsPanel's one caller draws every result with it:
// a mark, the name over its address, and one button on the right — "Add"
// (ink, sparkles; "Add · US$1" when adding costs one) for a place Google
// holds alone, "Open" (muted) for one Mesita holds. A Location has no
// button: it is an area, not a place. (The Pay page's PlaceActionRow, in
// pay/, is another component.)
//
// The button is small (Pato, 2026-11-22, MESITA-4681: "generate button
// maybe smaller, Open button too"): the name leads the row.
//
// The body and the button are siblings, never nested: the body anchors the
// map (MESITA-1405) and the button opens or creates.

export type PlaceRowAction = {
  onMesita: boolean;
  onClick: () => void;
  /** A new place's price, when adding costs one (MESITA-5180): the button
   *  reads "Add · US$1" instead of "Add". */
  price?: string | null;
};

export function SearchResultRow({
  mark,
  title,
  subtitle,
  onRowClick,
  rowLabel,
  action,
  className,
  pending = false,
}: {
  mark: React.ReactNode;
  title: string;
  subtitle?: string | null;
  /** The anchor tap. Without it the body is plain text (no tap). */
  onRowClick?: () => void;
  /** Spoken name of the body button. */
  rowLabel?: string;
  action?: PlaceRowAction | null;
  className?: string;
  /** The tap is resolving: the body reads busy and ignores taps. */
  pending?: boolean;
}) {
  const body = (
    <>
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
        {mark}
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-foreground block truncate text-sm font-semibold">
          {title}
        </span>
        {subtitle ? (
          <span className="text-muted-foreground block truncate text-xs">
            {subtitle}
          </span>
        ) : null}
      </span>
    </>
  );

  return (
    <div className={cn("flex items-center gap-3 py-3", className)}>
      {onRowClick ? (
        <button
          type="button"
          onClick={onRowClick}
          disabled={pending}
          aria-busy={pending}
          aria-label={rowLabel}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left transition active:opacity-70",
            pending && "opacity-60",
          )}
        >
          {body}
        </button>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-3">{body}</span>
      )}
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          aria-label={
            action.onMesita
              ? `Open ${title}`
              : action.price
                ? `Add ${title} to Mesita for ${action.price}`
                : `Add ${title} to Mesita`
          }
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition active:scale-[0.97]",
            action.onMesita
              ? "bg-muted text-foreground"
              : "bg-foreground text-paper",
          )}
          data-place-row-action={action.onMesita ? "open" : "create"}
        >
          {action.onMesita ? null : (
            <Sparkles className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
          )}
          {action.onMesita
            ? "Open"
            : action.price
              ? `Add · ${action.price}`
              : // "ADD" (Pato, 2026-11-29, MESITA-5189: "change generate for
                // add, add is shorter and cleaner").
                "Add"}
        </button>
      ) : null}
    </div>
  );
}
