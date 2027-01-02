import { cn } from "@/lib/utils";

// THE ONE CHIP (MESITA-8263): the design system's Chip. 36px tall, 15px
// semibold, `fill` at rest and `ink` when picked, so a row of chips never
// competes with the main button. Over the map a resting chip is `paper` with
// `shadow-card`. A touch answers over 44px.
export const chipLook = (on: boolean, rest?: { overMap?: boolean; className?: string }) =>
  cn(
    "relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-ds-subhead font-semibold whitespace-nowrap transition outline-none before:absolute before:inset-x-0 before:-inset-y-1 focus-visible:ring-2 focus-visible:ring-ds-ink focus-visible:ring-inset",
    rest?.overMap && "shadow-ds-card",
    on
      ? "bg-ds-ink text-ds-on-dark focus-visible:ring-ds-pink-200"
      : rest?.overMap
        ? "bg-ds-paper text-ds-ink hover:bg-ds-fill"
        : "bg-ds-fill text-ds-ink hover:bg-ds-fill-strong",
    rest?.className,
  );
