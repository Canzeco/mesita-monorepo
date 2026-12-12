import { placeDateIso, placeTz } from "@/generated/shared/lib/place-time";
import { clock, day, moment } from "@/lib/clock";
import { guestTag } from "@/lib/i18n/date-tag";

// A RESERVATION'S TIMES READ ON THE PLACE'S CLOCK, in the guest's language
// (MESITA-5954), written as every ticket writes them (lib/clock.ts). A place
// with no usable zone reads on Mexico City's, never the device's.

/** "Fri, Dec 18": the table's day. */
export function dayLine(iso: string | null, tz: string | null): string {
  return day(iso, { timeZone: placeTz(tz), weekday: true });
}

/** "8:30 PM": the table's time. */
export function timeLine(iso: string | null, tz: string | null): string {
  return clock(iso, placeTz(tz));
}

/** "Fri, Dec 18, 8:30 PM". */
export function whenLine(iso: string, tz: string | null): string {
  return [dayLine(iso, tz), timeLine(iso, tz)].filter(Boolean).join(", ");
}

/** When something happened, on the place's clock: "11:20 AM" on its today,
 *  else "Dec 11, 11:20 AM". */
export function momentLine(iso: string | null, tz: string | null, nowMs: number): string | null {
  return moment(iso, nowMs, placeTz(tz));
}

/** The weekday a moment falls on when it is not the place's today: "Friday". */
export function weekdayLine(iso: string, tz: string | null, nowMs: number): string | null {
  const at = Date.parse(iso);
  if (Number.isNaN(at) || placeDateIso(0, tz, at) === placeDateIso(0, tz, nowMs)) return null;
  return new Date(at).toLocaleDateString(guestTag(), { weekday: "long", timeZone: placeTz(tz) });
}
