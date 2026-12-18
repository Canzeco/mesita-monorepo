// Activity › Reservations (MESITA-7413): its row and its columns, one
// definition for the screen and the CSV. The status word and colour are the
// ticket catalog's.
import { ticketStatus } from "@mesita/place-profile/lib/ticket-catalog";
import { isoLocal, when } from "@/lib/monitor";
import type { Column } from "@/lib/monitor-columns";

export type BookingCursor = { created_at: string; id: string } | null;

export type BookingRow = {
  id: string;
  reserved_at: string;
  party_size: number;
  /** The catalog's key; null for a stored state it does not hold. */
  ticket_status: string | null;
  /** The name the table is under. */
  name: string | null;
  notes: string | null;
  reference_code: string | null;
  created_at: string;
};

export type BookingsPage = { rows: BookingRow[]; next: BookingCursor; total: number | null; timezone: string };

const status = (r: BookingRow) => (r.ticket_status ? ticketStatus("reservation", r.ticket_status) : null);

export const bookingName = (r: BookingRow): string => r.name ?? "Guest";

export const BOOKING_COLUMNS: Column<BookingRow>[] = [
  { label: "Table for", phone: "sub", text: (r, tz, lng) => when(r.reserved_at, tz, lng), csv: (r, tz) => isoLocal(r.reserved_at, tz) },
  { label: "People", numeric: true, text: (r) => String(r.party_size) },
  { label: "Asked", phone: "hide", text: (r, tz, lng) => when(r.created_at, tz, lng), csv: (r, tz) => isoLocal(r.created_at, tz) },
  { label: "Reference", phone: "hide", text: (r) => r.reference_code ?? "—" },
  { label: "Notes", csvOnly: true, text: (r) => r.notes ?? "—" },
  { label: "Status", text: (r) => status(r)?.label ?? "—", tone: (r) => status(r)?.color ?? null },
];
