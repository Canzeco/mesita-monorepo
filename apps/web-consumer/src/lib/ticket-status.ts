// ONE STATUS, ONE COLOUR, ON EVERY TICKET (Pato, 2026-11-30, MESITA-5279:
// "in all the tickets, visits too, display a quick status at the right, with
// color … all tickets must display one status"). A reservation, a visit, a
// voucher and a gift each stand on exactly one step of their flow (Notion
// Docs › Tickets draws the four), and the row says it in one box:
//
//   green   done: it worked and it is yours       Paid · Available · Taken · Confirmed
//   amber   waiting on someone, nothing final yet Open · Billed · Paying · Pending · Booking · Waiting
//   blue    on its way to you, only time is left  Bonus pending · On hold
//   grey    over: nothing more happens            Refunded · Taken back · Cancelled · Passed · Not confirmed
//
// No red: red is the Premier seal's. A plain module: no React.

export type StatusTone = "green" | "amber" | "blue" | "grey";

export type TicketStatus = { label: string; tone: StatusTone };

/** The box: a soft fill and its ink, 12px semibold, never wrapping. */
export const STATUS_BOX_CLASS = "inline-flex items-center rounded-md px-2 py-1 text-xs leading-none font-semibold whitespace-nowrap";

export const STATUS_TONE_CLASS: Record<StatusTone, string> = {
  green: "bg-green-100 text-green-800",
  amber: "bg-amber-100 text-amber-900",
  blue: "bg-blue-100 text-blue-800",
  grey: "bg-muted text-muted-foreground",
};
