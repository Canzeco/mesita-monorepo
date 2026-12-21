import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

// The design system's Badge (MESITA-7625, assets/design-system/build.py): a
// 20px capsule with a 12px icon and a 12px semibold word. `default` is the
// `ink` badge, `secondary` grey, `destructive` the red status, `outline` grey
// words inside a hairline.
const badgeVariants = cva(
  "inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 text-[12px] leading-4 font-semibold whitespace-nowrap transition-[color,box-shadow] focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-ds-ink text-ds-on-dark",
        secondary: "bg-ds-status-grey text-ds-status-grey-ink",
        destructive: "bg-ds-status-red text-ds-status-red-ink",
        outline: "border-ds-separator text-ds-muted",
        ghost: "text-ds-muted",
        link: "text-ds-tint-text underline-offset-4 [a&]:hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge };
