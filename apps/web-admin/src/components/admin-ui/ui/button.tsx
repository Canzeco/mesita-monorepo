import { cva, type VariantProps } from "class-variance-authority";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "../classes";

// shadcn `button`, edited to the design system's Button (MESITA-7627,
// assets/design-system/build.py): a capsule, 50px with a 17px semibold word or
// 30px with a 15px bold word in a row. primary is the pink tint with dark
// words, never white; secondary is the grey fill; ghost is plain pink words;
// danger is the system's destructive words (no red fill: the system has no red
// button), on the grey fill when it is a dialog's yes. Pressed dims to
// opacity-pressed, disabled to opacity-disabled. 44px hit area; the kit ring.
export const buttonVariants = cva(
  `inline-flex shrink-0 items-center justify-center gap-ds-sm rounded-ds-full whitespace-nowrap transition active:opacity-ds-pressed disabled:cursor-not-allowed disabled:opacity-ds-disabled aria-disabled:cursor-not-allowed aria-disabled:opacity-ds-disabled [&_svg]:shrink-0 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`,
  {
    variants: {
      tone: {
        primary: "bg-ds-tint text-ds-on-tint",
        tinted: "bg-ds-tint-soft text-ds-tint-soft-text",
        secondary: "bg-ds-fill text-ds-ink",
        ghost: "text-ds-tint-text",
        danger: "bg-ds-fill text-ds-danger",
        "danger-ghost": "text-ds-danger",
      },
      size: {
        md: "h-ds-size-button px-ds-2xl text-ds-headline font-semibold",
        sm: "h-ds-size-button-small px-ds-lg text-ds-subhead font-bold",
        field: "h-12 px-ds-2xl text-ds-headline font-semibold",
        icon: "size-ds-size-button-small p-0",
      },
    },
    defaultVariants: { tone: "primary", size: "md" },
  },
);

export type ButtonVariantProps = VariantProps<typeof buttonVariants>;
