import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../cn";

// shadcn `alert`, edited to the design system (MESITA-7627): the kit's
// Notice wears the system's status tones on a 12px-corner box, 15px words.
const alertVariants = cva(
  "flex w-full items-start gap-ds-sm rounded-ds-md p-ds-md text-ds-subhead [&>svg]:mt-0.5 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0",
  {
    variants: {
      tone: {
        error: "bg-ds-status-red text-ds-status-red-ink",
        warning: "bg-ds-status-amber text-ds-status-amber-ink",
        info: "bg-ds-fill text-ds-muted",
        success: "bg-ds-status-green text-ds-status-green-ink",
      },
    },
    defaultVariants: { tone: "info" },
  },
);

function Alert({
  className,
  tone,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" className={cn(alertVariants({ tone }), className)} {...props} />;
}

export { Alert };
