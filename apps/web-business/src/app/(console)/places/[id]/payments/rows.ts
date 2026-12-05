// One layout for every box on Offers (Pato, 2026-11-24, MESITA-4885; the
// three Offers Setup steps share it since MESITA-5432). A row is a mark tile,
// a title and one grey line on the left, one value and at most one button on
// the right, all ending on one edge; on a phone the controls drop under the
// text.
import { cn } from "@/lib/utils";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";

export const ROW = "flex scroll-mt-24 items-center gap-4 px-5 py-3 text-sm sm:px-6 sm:min-h-17";
export const STACK = "flex-wrap gap-y-2.5 sm:flex-nowrap";
export const TEXT = "min-w-0 flex-1";
export const STACK_TEXT = "min-w-0 basis-full sm:basis-0 sm:flex-1";
export const CONTROLS = "flex w-full shrink-0 items-center justify-between gap-4 sm:w-auto sm:justify-end";
export const VALUE = "shrink-0 text-right font-semibold whitespace-nowrap tabular-nums";
export const ROWS = "divide-border border-border divide-y border-t";
/** Every row button is this one size. */
export const ACTION = cn(PILL_BUTTON_CLASS, "h-10 shrink-0 px-4 text-sm whitespace-nowrap");
/** The quiet grey button (Cancel, Request more, Withdraw). */
export const QUIET = "bg-muted text-foreground hover:bg-muted/70 hover:opacity-100";
/** The 36px mark tile at the start of a row. */
export const MARK = "bg-muted text-foreground grid size-9 shrink-0 place-items-center rounded-lg";

// THE TWO ACTION COLOURS (MESITA-5795, Genesis N3: "more color … the Pay tab
// has two cards, Buy Credits and Pay Bill"): the brand's action tokens
// (brand.json color.action, BRAND-TOKENS in globals.css), the same green and
// blue the Consumer App gives the two tiles. Ink words on both, never white.
// Read through the custom properties, so no colour is written here.
/** Buy Credits green: the card's mark and stripe, and a voucher switched on. */
export const BUY_CREDITS = "bg-action-buy-credits text-(--action-buy-credits-foreground)";
/** The Buy Credits green as a light tint under ink: a voucher's bonus. */
export const BUY_CREDITS_TINT = "bg-action-buy-credits/15 text-foreground";
/** Pay Bill blue: the card's mark and stripe. */
export const PAY_BILL = "bg-(--action-pay-bill) text-(--action-pay-bill-foreground)";
/** The 6px stripe across the top of an action card. */
export const STRIPE_BAR = "h-1.5 w-full shrink-0";
/** A notice that something waits on a step: the catalog's amber words. */
export const WAITING = "text-status-amber-foreground text-sm";
