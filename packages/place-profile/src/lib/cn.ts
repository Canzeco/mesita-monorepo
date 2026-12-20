import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Same merge rules as the consumer `cn`: `rounded-panel` is a named radius,
// not a t-shirt step. Unextended twMerge would drop it next to `rounded-lg`.
// The design system's `ds-` utilities (MESITA-7506, generated into each
// host's globals.css by `deno task sync-design`) are named steps too: without
// them twMerge reads `text-ds-subhead` as a colour and drops it next to
// `text-foreground`.
const DS_TEXT = [
  "ds-large-title", "ds-title-1", "ds-title-2", "ds-title-3", "ds-headline", "ds-body", "ds-callout",
  "ds-subhead", "ds-footnote", "ds-caption-1", "ds-caption-2", "ds-eyebrow",
  "ds-money-huge", "ds-money-large", "ds-money-title", "ds-money-line", "ds-wordmark",
];
const DS_SIZE = ["ds-xs", "ds-sm", "ds-md", "ds-lg", "ds-xl", "ds-2xl", "ds-3xl"];

const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: DS_TEXT,
      radius: ["panel", ...DS_SIZE, "ds-full"],
      shadow: ["ds-card", "ds-float", "ds-segment"],
      spacing: [...DS_SIZE, "ds-size-row", "ds-size-button", "ds-size-button-small"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
