// Shared Tailwind class strings for the guest web's form primitives,
// imported from the old guest web's ui-classes.ts (MESITA-6436). Strings,
// not components, so a call site composes them with cn().

/** Destructive feedback: a notice, not an alert. */
export const ERROR_BOX_CLASS = "rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive";

/** The bottom-of-sheet action: full width, ink fill. */
export const PRIMARY_BUTTON_CLASS =
  "flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-foreground text-sm font-semibold text-paper transition disabled:opacity-60";

/** A sheet's semibold heading. */
export const SHEET_TITLE_CLASS = "text-xl font-semibold tracking-tight";
