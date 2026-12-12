import { timeOfDay } from "@/generated/shared/lib/money";
import { placeDateIso, placeTz } from "@/generated/shared/lib/place-time";
import { guestTag } from "@/lib/i18n/date-tag";

// A RESERVATION'S TIMES READ ON THE PLACE'S CLOCK, in the guest's language
// (MESITA-5954), and on the one 24-hour clock every ticket uses (MESITA-6154).
// A place with no usable zone reads on Mexico City's, never the device's.

function parsed(iso: string | null | undefined): Date | null {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}

/** "Fri Nov 13": the table's day. */
export function dayLine(iso: string | null, tz: string | null, tag: string = guestTag()): string {
  const at = parsed(iso);
  if (!at) return "";
  const timeZone = placeTz(tz);
  try {
    return `${at.toLocaleDateString(tag, { weekday: "short", timeZone })} ${at.toLocaleDateString(tag, { month: "short", day: "numeric", timeZone })}`;
  } catch {
    // A tag the runtime refuses: still the place's day.
    return at.toLocaleDateString(undefined, { timeZone });
  }
}

/** "21:00": the table's time. */
export function timeLine(iso: string | null, tz: string | null): string {
  const at = parsed(iso);
  return at ? timeOfDay(at, placeTz(tz)) : "";
}

/** "Fri Nov 13 · 21:00". */
export function whenLine(iso: string, tz: string | null, tag: string = guestTag()): string {
  return [dayLine(iso, tz, tag), timeLine(iso, tz)].filter(Boolean).join(" · ");
}

/** When something happened: "11:20" on the place's today, else with its day. */
export function momentLine(iso: string | null, tz: string | null, nowMs: number): string | null {
  const at = parsed(iso);
  if (!at) return null;
  const same = placeDateIso(0, tz, at.getTime()) === placeDateIso(0, tz, nowMs);
  return (same ? timeLine(iso, tz) : whenLine(at.toISOString(), tz)) || null;
}
