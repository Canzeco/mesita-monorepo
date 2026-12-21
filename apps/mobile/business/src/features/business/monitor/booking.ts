import { ticketStatus, type StatusColor } from "@/generated/shared/lib/ticket-catalog";

import type { BookingRow } from "./api";

// Activity › Reservations' row (the web's lib/bookings.ts, MESITA-7413): the
// status word and colour are the ticket catalog's.

export function bookingStatus(r: BookingRow): { label: string; color: StatusColor } | null {
  const s = r.ticket_status ? ticketStatus("reservation", r.ticket_status) : null;
  return s ? { label: s.label, color: s.color } : null;
}

/** The name the table is under, else Guest. */
export const bookingName = (r: BookingRow): string => r.name ?? "Guest";
