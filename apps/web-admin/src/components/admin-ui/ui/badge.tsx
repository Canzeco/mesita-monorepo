import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { cn } from "../cn";

// shadcn `badge`, edited to the admin tones (no primary): the kit's Chip.
// Its fills are the brand's status colours (MESITA-5671): success = green,
// warning = amber, danger = red (globals.css maps the first two). Its words
// stay small capitals, because pages hand it raw words ("yes", "error").
const PILL = "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 whitespace-nowrap";
const BADGE_BASE = `${PILL} type-meta font-semibold tracking-wide uppercase`;

const badgeVariants = cva(
  BADGE_BASE,
  {
    variants: {
      tone: {
        neutral: "border-border text-muted-foreground bg-card",
        success: "bg-success-subtle text-success border-transparent",
        warning: "bg-warning-subtle text-warning border-transparent",
        danger: "bg-status-red text-status-red-foreground border-transparent",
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
// The box is the type scale's `xs` step, which the brand names for status
// boxes, in the catalog word's own case: a status reads here as it does in
// Mesita Business and the guest app ("Confirmed", never "CONFIRMED").
const STATUS_BOX_BASE = `${PILL} border-transparent text-xs font-semibold`;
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
      className={cn(STATUS_BOX_BASE, STATUS_BOX[color], className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants, StatusBadge };
