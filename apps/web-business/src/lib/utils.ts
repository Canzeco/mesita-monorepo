import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The design system's utility names (the generated `--ds-*` block in
 *  globals.css, MESITA-7626). Without them tailwind-merge reads
 *  `text-ds-body` as a text COLOUR and drops it beside `text-ds-muted`, and
 *  never lets `p-0` beat `p-ds-xl`. */
const DS = (...names: string[]) => names.map((n) => `ds-${n}`);
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: DS("large-title", "title-1", "title-2", "title-3", "headline", "body", "callout", "subhead", "footnote", "caption-1", "caption-2", "eyebrow", "money-huge", "money-large", "money-title", "money-line", "wordmark"),
      spacing: DS("xs", "sm", "md", "lg", "xl", "2xl", "3xl", "size-row", "size-button", "size-button-small"),
      radius: DS("xs", "sm", "md", "lg", "xl", "full"),
      shadow: DS("card", "float", "segment"),
    },
  },
});

/** Tailwind classes joined, a later class winning over an earlier one it
 *  conflicts with. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A server figure that may arrive as a number or as a numeric string (a
 *  Postgres `numeric`): the finite number, else null. */
export function numberOrNull(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}
