// Payments' shared row pieces (MESITA-4885; the console's settings rows since
// MESITA-6781): label · value · at most one button, one edge; on a phone they
// stack.
import { cn } from "@/lib/utils";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";

/** Accounts' rows (MESITA-6781): label · value · controls, the settings
 *  rows' own columns, so the whole console lines up. */
export const ACCOUNT_ROW = "grid scroll-mt-24 grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 text-ds-subhead sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-center sm:px-6";
/** A capacity inside setup's third step (MESITA-7752): its words, then its
 *  status and button. */
export const SETUP_ROW = "grid scroll-mt-24 grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 text-ds-subhead sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center";
export const LABEL = "text-muted-foreground";
export const CONTROLS = "flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 sm:justify-end";
/** Every row button is this one size. */
export const ACTION = cn(PILL_BUTTON_CLASS, "h-10 shrink-0 px-4 text-ds-subhead whitespace-nowrap");
/** The quiet outlined button (Cancel, Request more, Withdraw). */
export const QUIET = "border-border bg-card text-foreground hover:bg-muted border hover:opacity-100";
/** A notice that something waits on a step: the catalog's amber words. */
export const WAITING = "text-status-amber-foreground text-ds-subhead";
