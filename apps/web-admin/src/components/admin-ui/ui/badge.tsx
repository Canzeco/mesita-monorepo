import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { cn } from "../cn";

// shadcn `badge`, edited to the admin tones (no primary): the kit's Chip.
const BADGE_BASE =
  "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 type-meta font-semibold tracking-wide whitespace-nowrap uppercase";

const badgeVariants = cva(
  BADGE_BASE,
  {
    variants: {
      tone: {
        neutral: "border-border text-muted-foreground bg-card",
        success: "bg-success-subtle text-success border-transparent",
        warning: "bg-warning-subtle text-warning border-transparent",
        danger: "bg-destructive/10 text-destructive border-transparent",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

function Badge({
  className,
  tone,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

// The status box of a ticket (MESITA-5582): the brand's five status colours
// (assets/brand/brand.json color.status), one per colour name of the ticket
// status catalog. The fill and the words on it, never a tone of the kit.
const STATUS_BOX: Record<StatusColor, string> = {
  green: "bg-status-green text-status-green-foreground",
  amber: "bg-status-amber text-status-amber-foreground",
  blue: "bg-status-blue text-status-blue-foreground",
  grey: "bg-status-grey text-status-grey-foreground",
  red: "bg-status-red text-status-red-foreground",
};

function StatusBadge({
  className,
  color,
  ...props
}: React.ComponentProps<"span"> & { color: StatusColor }) {
  return (
    <span
      data-slot="status-badge"
      data-status-color={color}
      className={cn(BADGE_BASE, "border-transparent", STATUS_BOX[color], className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants, StatusBadge };
