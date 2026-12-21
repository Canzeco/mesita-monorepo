import * as React from "react";
import { cn } from "../cn";

/** The design system's Field box (MESITA-7627): 48px, white, a hairline edge,
 *  a 12px corner, 17px text (so iOS never zooms); focus turns the edge
 *  tint-text, 2px. No width or padding. */
export const FIELD_BOX_CLASS =
  "border-ds-border bg-ds-paper placeholder:text-ds-faint min-w-0 rounded-ds-md border text-ds-body outline-hidden transition focus-visible:border-ds-tint-text focus-visible:ring-1 focus-visible:ring-ds-tint-text disabled:cursor-not-allowed disabled:opacity-ds-disabled";

/** The one-line field: the box at 48px. */
export const INPUT_FRAME_CLASS = `${FIELD_BOX_CLASS} h-12`;

function Input({
  className,
  type,
  leading = false,
  ...props
}: React.ComponentProps<"input"> & {
  /** Room for an adornment inside the left edge. */
  leading?: boolean;
}) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(INPUT_FRAME_CLASS, "w-full", leading ? "pr-ds-lg pl-10" : "px-ds-lg", className)}
      {...props}
    />
  );
}

export { Input };
