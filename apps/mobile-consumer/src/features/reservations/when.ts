import { placeTz } from "@/generated/shared/lib/place-time";
import { guestTag } from "@/lib/i18n/date-tag";

/** "Fri Nov 13 · 9:00 PM", on the place's clock, in the guest's language
 *  ("vie 13 nov · 21:00", MESITA-5954). A place with no usable zone reads on
 *  Mexico City's clock, never the device's (place-time's placeTz). */
export function whenLine(iso: string, tz: string | null, tag: string = guestTag()): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return "";
  const timeZone = placeTz(tz);
  try {
    const weekday = at.toLocaleDateString(tag, { weekday: "short", timeZone });
    const monthDay = at.toLocaleDateString(tag, { month: "short", day: "numeric", timeZone });
    const time = at.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit", timeZone });
    return `${weekday} ${monthDay} · ${time}`;
  } catch {
    // A tag the runtime refuses: still the place's clock.
    return at.toLocaleString(undefined, { timeZone });
  }
}
