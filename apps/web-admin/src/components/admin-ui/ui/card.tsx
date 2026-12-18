import * as React from "react";
import { cn } from "../cn";

// shadcn `card`, cut to the surface: the kit's SectionCard draws the header.
function Card({
  className,
  danger = false,
  inset = false,
  ...props
}: React.ComponentProps<"section"> & { danger?: boolean; inset?: boolean }) {
  return (
    <section
      data-slot="card"
      className={cn(
        "border p-4",
        inset ? "rounded-xl" : "rounded-2xl sm:p-6",
        danger ? "border-destructive/40 bg-destructive/5" : "border-border bg-card",
        className,
      )}
      {...props}
    />
  );
}

export { Card };
