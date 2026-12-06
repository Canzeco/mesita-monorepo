import { formatReservationWhen } from "@/lib/reservations-adapter";
import { placeTz } from "@mesita/place-profile/lib/place-time";

// How a guest's reservation reads: the Reserve page's list (MESITA-3609) and
// the place screen's button (MESITA-3640) share it.

/** "Fri Dec 5 · 7:30 PM", on the place's clock (`tz`) in the guest's
 *  `locale`: the one writer of a reservation's time on the web
 *  (formatReservationWhen). */
export function whenLine(iso: string, tz: string | null, locale?: string): string {
  return formatReservationWhen(iso, tz, locale);
}

/** The reservation's day and time as parts, on the place's clock (`tz`) in
 *  the guest's `locale`: { weekday: "Fri", date: "Dec 5", time: "7:30 PM" }. */
export function whenParts(
  iso: string,
  tz: string | null,
  locale?: string,
): { weekday: string; date: string; time: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const lang = !locale || locale === "en" ? "en-US" : locale;
  const timeZone = placeTz(tz);
  return {
    weekday: d.toLocaleDateString(lang, { weekday: "short", timeZone }),
    date: d.toLocaleDateString(lang, { month: "short", day: "numeric", timeZone }),
    time: d.toLocaleTimeString(lang, { hour: "numeric", minute: "2-digit", timeZone }),
  };
}
