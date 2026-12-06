import type { EFReservationRow } from "@/lib/api/reservations";
import { formatReservationWhen } from "@/lib/reservations-adapter";
import { reservationStatus } from "@/lib/reservation-status";

// How a guest's reservation reads in one line: the Reserve page's list
// (MESITA-3609) and the place screen's button (MESITA-3640) share it.

/** "Fri Dec 5 · 7:30 PM", on the place's clock (`tz`) in the guest's
 *  `locale`: the one writer of a reservation's time on the web
 *  (formatReservationWhen). */
export function whenLine(iso: string, tz: string | null, locale?: string): string {
  return formatReservationWhen(iso, tz, locale);
}

/** The reservation's status in the catalog's word (MESITA-5580). */
export function statusLabel(row: EFReservationRow): string {
  return reservationStatus(row).label;
}
