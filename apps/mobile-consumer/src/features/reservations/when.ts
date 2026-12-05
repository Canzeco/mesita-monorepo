import { guestTag } from "@/lib/i18n/date-tag";

/** "Fri Nov 13 · 9:00 PM", on the place's clock, in the guest's language
 *  ("vie 13 nov · 21:00", MESITA-5954). */
export function whenLine(iso: string, tz: string | null, tag: string = guestTag()): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return "";
  const zone = tz || undefined;
  try {
    const weekday = at.toLocaleDateString(tag, { weekday: "short", timeZone: zone });
    const monthDay = at.toLocaleDateString(tag, { month: "short", day: "numeric", timeZone: zone });
    const time = at.toLocaleTimeString(tag, { hour: "numeric", minute: "2-digit", timeZone: zone });
    return `${weekday} ${monthDay} · ${time}`;
  } catch {
    // A zone the runtime refuses: the device's clock, still in the guest's tag.
    return at.toLocaleString(tag);
  }
}
