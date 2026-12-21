import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

// The design system's Button (MESITA-7625, assets/design-system/build.py): a
// capsule, 50px tall with a 17px semibold word, or 30px and 15px bold when
// small. `default` is `primary` (pink `tint` under dark words, never white),
// `secondary` the tinted second choice, `outline` the grey button, `ghost` and
// `link` plain `tint-text` words, `destructive` red words with no fill.
// Pressed dims to `opacity-pressed`; disabled is `opacity-disabled`.
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full text-[17px] leading-[22px] font-semibold whitespace-nowrap transition-all outline-none active:opacity-ds-pressed focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-ds-disabled aria-invalid:ring-ds-danger/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
  {
    variants: {
      variant: {
        default: "bg-ds-tint text-ds-on-tint",
        destructive: "text-ds-danger focus-visible:ring-ds-danger/20",
        outline: "bg-ds-fill text-ds-ink",
        secondary: "bg-ds-tint-soft text-ds-tint-soft-text",
        ghost: "text-ds-tint-text hover:bg-ds-tint-soft",
        link: "text-ds-tint-text underline-offset-4 hover:underline",
      },
      size: {
        default: "h-[50px] px-5",
        xs: "h-[30px] gap-1 px-3 text-[13px] leading-[18px] font-bold [&_svg:not([class*='size-'])]:size-3",
        sm: "h-[30px] gap-1 px-3 text-[15px] leading-5 font-bold",
        lg: "h-[50px] px-6",
        icon: "size-[50px]",
        "icon-xs": "size-[30px] [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-[30px]",
        "icon-lg": "size-[50px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button };
