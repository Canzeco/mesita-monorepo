"use client";

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// A SEARCH RESULT'S ROW (imported from the old guest web's SearchResultRow.tsx,
// f89818baa^; MESITA-6438; Pato, MESITA-2931). A mark, the name over its
// address, and one small button on the right. On the web every row is a
// Mesita place the map already loaded, so the button is always Open (muted);
// the old ink Add for a Google-only row is gone with the typed Google search.
//
// The body and the button are siblings, never nested: the body selects the
// place on the map, the button opens it.

export function SearchResultRow({
  mark,
  title,
  subtitle,
  onRowClick,
  rowLabel,
  onOpen,
  openLabel,
  className,
}: {
  mark: ReactNode;
  title: string;
  subtitle?: string | null;
  /** Select the place on the map. */
  onRowClick: () => void;
  /** Spoken name of the body button. */
  rowLabel?: string;
  /** Open the place. */
  onOpen: () => void;
  /** The button's word ("Open"). */
  openLabel: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3 py-3", className)}>
      <button
        type="button"
        onClick={onRowClick}
        aria-label={rowLabel}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left transition active:opacity-70"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">{mark}</span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-sm font-semibold">{title}</span>
          {subtitle ? <span className="text-muted-foreground block truncate text-xs">{subtitle}</span> : null}
        </span>
      </button>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${openLabel} ${title}`}
        className="bg-muted text-foreground inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold transition active:scale-[0.97]"
        data-place-row-action="open"
      >
        {openLabel}
      </button>
    </div>
  );
}
