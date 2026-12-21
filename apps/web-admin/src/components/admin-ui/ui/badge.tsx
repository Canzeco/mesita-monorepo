import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { cn } from "../cn";

// shadcn `badge`, edited to the design system's Badge (MESITA-7627): a 20px
// capsule, 12px semibold, in the word's own case. Its fills are the system's
// status tones: success = green, warning = amber, danger = red, neutral = grey.
const PILL = "inline-flex w-fit shrink-0 items-center gap-ds-xs rounded-ds-full whitespace-nowrap";
const BADGE_BASE = `${PILL} h-5 px-ds-sm text-ds-caption-1 font-semibold`;

const badgeVariants = cva(
  BADGE_BASE,
  {
    variants: {
      tone: {
        neutral: "bg-ds-status-grey text-ds-status-grey-ink",
        success: "bg-ds-status-green text-ds-status-green-ink",
        warning: "bg-ds-status-amber text-ds-status-amber-ink",
        danger: "bg-ds-status-red text-ds-status-red-ink",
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
// The box is the design system's StatusBox (MESITA-7627): 12px semibold,
// 3px by 10px, in the catalog word's own case: a status reads here as it does
// in Mesita Business and the guest app ("Confirmed", never "CONFIRMED").
const STATUS_BOX_BASE = `${PILL} px-2.5 py-0.75 text-ds-caption-1 font-semibold`;
const STATUS_BOX: Record<StatusColor, string> = {
  green: "bg-ds-status-green text-ds-status-green-ink",
  amber: "bg-ds-status-amber text-ds-status-amber-ink",
  blue: "bg-ds-status-blue text-ds-status-blue-ink",
  grey: "bg-ds-status-grey text-ds-status-grey-ink",
  red: "bg-ds-status-red text-ds-status-red-ink",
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

export { Badge, StatusBadge };
