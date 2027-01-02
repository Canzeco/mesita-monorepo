import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

// THE ONE BUTTON (MESITA-7625, MESITA-8259): the design system's Button
// (assets/design-system/build.py), a capsule 50px tall with a 17px semibold
// word. A kind says what the button does, never how it looks:
//   primary      the screen's one main action, pink under dark words
//   dark         paying, and Reserve on a place
//   tinted       the second choice beside a primary; tintedDark on `ink`
//   grey         a quiet action inside a card
//   buy          only what buys a voucher
//   plain        a way out: Not now, Cancel
//   destructive  a destructive yes
// `small` is 30px for the end of a row or a card, `medium` the 40px of the
// dark bar and the place card. Both answer a touch over 44px. A link that
// looks like a button wears `buttonLook`.
const look = cva(
  "relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition outline-none active:opacity-ds-pressed focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-ds-disabled [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      kind: {
        primary: "bg-ds-tint text-ds-on-tint hover:opacity-90",
        dark: "bg-ds-ink text-ds-on-dark hover:opacity-90",
        tinted: "bg-ds-tint-soft text-ds-tint-soft-text hover:opacity-90",
        tintedDark: "bg-ds-pink-950 text-ds-pink-200 hover:opacity-90",
        grey: "bg-ds-fill text-ds-ink hover:bg-ds-fill-strong",
        buy: "bg-ds-buy-credits text-ds-on-buy-credits hover:opacity-90",
        plain: "text-ds-tint-text hover:bg-ds-tint-soft",
        destructive: "text-ds-danger hover:bg-ds-fill",
      },
      size: {
        default: "h-[50px] px-5 text-ds-body [&_svg]:size-[18px]",
        medium:
          "h-10 px-4 text-ds-subhead before:absolute before:inset-x-0 before:-inset-y-0.5 [&_svg]:size-4",
        small:
          "h-[30px] gap-1 px-3 text-ds-subhead font-bold before:absolute before:inset-x-0 before:-inset-y-[7px] [&_svg]:size-4",
      },
      full: { true: "w-full" },
    },
    defaultVariants: { kind: "primary", size: "default" },
  },
);

type Look = VariantProps<typeof look>;

/** The button's classes, for a link or a span drawn as one. */
export const buttonLook = (kind?: Look["kind"], rest?: Omit<Look, "kind"> & { className?: string }) =>
  cn(look({ kind, size: rest?.size, full: rest?.full }), rest?.className);

export function Button({
  className,
  kind,
  size,
  full,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<"button"> & Look & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      type={asChild ? undefined : (type ?? "button")}
      className={buttonLook(kind, { size, full, className })}
      {...props}
    />
  );
}
