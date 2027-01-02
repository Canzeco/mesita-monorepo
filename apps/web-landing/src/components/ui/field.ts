import { cn } from "@/lib/utils";

// THE ONE FIELD (MESITA-8263): the design system's Field. 48px tall, a 1px
// `border` edge that turns `tint-text` and 2px on focus, `radius-md`, and
// 17px words so a phone never zooms the page. A textarea takes `area`.
const FIELD =
  "w-full rounded-ds-md border border-ds-border bg-ds-paper px-4 text-ds-body font-normal text-ds-ink outline-none placeholder:text-ds-faint focus-visible:border-ds-tint-text focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ds-tint-text";

export const FIELD_LOOK = cn(FIELD, "h-12");
export const AREA_LOOK = cn(FIELD, "min-h-32 resize-none py-3");
/** The label over a field, and the error line under a form. */
export const FIELD_LABEL =
  "flex flex-col gap-2 text-ds-subhead font-semibold text-ds-ink";
export const FIELD_ERROR = "text-ds-footnote text-ds-danger";
