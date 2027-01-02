"use client";

import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";

// A SEARCH RESULT'S ROW (imported from the old guest web's SearchResultRow.tsx,
// f89818baa^; MESITA-6438; Pato, MESITA-2931). A mark, the name over its
// address, an optional tag (On Mesita · Not on Mesita, MESITA-7298), and at
// most one small button on the right: Open (muted) for a Mesita place, Add
// (wine) for a Google place Mesita lacks, none for a Location.
//
// The body and the button are siblings, never nested.

const PINK = "var(--ds-tint)";

export function SearchResultRow({
  mark,
  title,
  subtitle,
  tag,
  onRowClick,
  rowLabel,
  action,
  className,
}: {
  mark: ReactNode;
  title: string;
  subtitle?: string | null;
  /** A small pill under the name. */
  tag?: ReactNode;
  /** The row's body. */
  onRowClick: () => void;
  /** Spoken name of the body button. */
  rowLabel?: string;
  /** The button on the right, if any. */
  action?: {
    kind: "open" | "add";
    label: string;
    spoken: string;
    onClick: () => void;
  } | null;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3 py-3", className)}>
      <button
        type="button"
        onClick={onRowClick}
        aria-label={rowLabel}
        className="rounded-ds-sm flex min-w-0 flex-1 items-center gap-3 text-left transition active:opacity-70"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center">
          {mark}
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-ds-subhead font-semibold">
            {title}
          </span>
          {subtitle ? (
            <span className="text-muted-foreground block truncate text-ds-caption-1">
              {subtitle}
            </span>
          ) : null}
          {tag ? <span className="mt-1 block">{tag}</span> : null}
        </span>
      </button>
      {action ? (
        <button
          type="button"
          onClick={action.onClick}
          aria-label={action.spoken}
          className={cn(
            "inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-ds-caption-1 font-semibold transition active:scale-[0.97]",
            action.kind === "open" ? "bg-muted text-foreground" : "text-ds-ink",
          )}
          style={action.kind === "add" ? { background: PINK } : undefined}
          data-place-row-action={action.kind}
        >
          {action.kind === "add" ? (
            <Sparkles aria-hidden className="h-3.5 w-3.5" strokeWidth={2.2} />
          ) : null}
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
