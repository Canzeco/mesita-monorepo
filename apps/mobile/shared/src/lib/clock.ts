import { guestTag } from "@/lib/i18n/date-tag";

// THE ONE CLOCK A GUEST READS (the Pay canvas, MESITA-6803): "8:30 PM" on
// every ticket, receipt and Reserve step, the way the guest's language writes
// it ("8:30 pm", "20:30"). Every time goes through here, so no two screens
// write one moment two ways.

// iOS puts a narrow no-break space before PM; the app's font draws a plain one.
// Spanish "p.m." loses its dots, or a sentence that ends on a time ends "p.m..".
const plain = (words: string) => words.replace(/[  ]/g, " ").replace(/\b([ap])\. ?m\./g, "$1m");

const valid = (at: Date | string | null | undefined): Date | null => {
  const d = typeof at === "string" ? new Date(at) : at;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** "8:30 PM", in `timeZone` or the phone's own. */
export function clock(at: Date | string | null | undefined, timeZone?: string): string {
  const d = valid(at);
  return d ? plain(d.toLocaleTimeString(guestTag(), { hour: "numeric", minute: "2-digit", ...(timeZone ? { timeZone } : {}) })) : "";
}

/** "Dec 2", or "Fri, Dec 18" with its weekday. */
export function day(at: Date | string | null | undefined, o: { timeZone?: string; weekday?: boolean } = {}): string {
  const d = valid(at);
  return d ? plain(d.toLocaleDateString(guestTag(), { month: "short", day: "numeric", ...(o.weekday ? { weekday: "short" } : {}), ...(o.timeZone ? { timeZone: o.timeZone } : {}) })) : "";
}

/** "Dec 2, 2026": a day with its year. No validity check: the caller answers a bad date. */
export function dayYear(d: Date, month: "short" | "long" = "short"): string {
  return d.toLocaleDateString(guestTag(), { day: "numeric", month, year: "numeric" });
}

/** When something happened: "3:40 PM" today, "Dec 2, 3:40 PM" on any other
 *  day. Null when the server did not say. */
export function moment(at: string | null | undefined, now: number = Date.now(), timeZone?: string): string | null {
  const d = valid(at);
  if (!d) return null;
  const on = (x: Date) => x.toLocaleDateString("en-CA", timeZone ? { timeZone } : {});
  return on(d) === on(new Date(now)) ? clock(d, timeZone) : `${day(d, { timeZone })}, ${clock(d, timeZone)}`;
}

/** A bookable slot, "20:30", as the guest reads it, and its two parts for a
 *  grid that says PM once: ["8:30", "PM"], ["20:30", ""]. */
export function slotClock(time: string): string {
  return clock(new Date(`2026-01-01T${time.padStart(5, "0")}:00Z`), "UTC") || time;
}
export function slotParts(time: string): [string, string] {
  const [hour, ...half] = slotClock(time).split(" ");
  return [hour, half.join(" ")];
}
