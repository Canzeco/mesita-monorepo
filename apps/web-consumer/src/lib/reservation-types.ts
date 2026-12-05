// Reservation entity. Booking metadata only — no money fields.

import type { TicketStatusKey } from "@mesita/place-profile/lib/ticket-catalog";

import type { TicketStatus } from "@/lib/ticket-status";

type ReservationAlternative = {
  time: string;
  date?: string;
  note?: string;
};

/** A `bookings.note.*` key of the web-consumer catalogs and what it
 *  interpolates. */
export type ReservationNote = {
  key: `bookings.note.${string}`;
  values?: Record<string, string>;
  /** A value that is a moment (`when`): its instant and the place's zone,
   *  written in the guest's language when the note is read
   *  (reservations-adapter.ts › noteValues, MESITA-5899). */
  dates?: Record<string, { iso: string; tz: string | null }>;
};

export type ReservationItem = {
  id: string;
  projectId: string;
  placeName: string;
  placePhoto: string | null;
  when: string;
  partySize: number;
  /** The reservation's status key in the ticket catalog (MESITA-5580):
   *  pending · calling · confirmed · declined · cancelled · expired ·
   *  completed. `status.key`, kept beside it for the screens' branches. */
  state: TicketStatusKey<"reservation">;
  /** The ONE status the row and the page show (MESITA-5282), from the
   *  catalog: its label and its colour. */
  status: TicketStatus<"reservation">;
  /** The one sentence under the status (lib/reservations-adapter.ts), as a
   *  catalog key and its values (MESITA-5816): the screen reads it through
   *  useT, so it follows the guest's language. */
  stateNote?: ReservationNote;
  /** The 8-digit code the Reservationist speaks on calls (live rows only). */
  referenceCode?: string;
  /** Raw ISO instant — the reschedule sheet seeds its pickers from it. */
  reservedAt?: string;
  /** The place's IANA zone (MESITA-3626): every slot is its wall clock. */
  placeTimezone?: string | null;
  /** The place's weekly hours, raw (MESITA-3953): the Reschedule sheet
   *  offers only times inside them. */
  placeHours?: unknown;
  notes?: string;
  /** Live + still ahead of us → the guest can still call it off / move it. */
  canCancel?: boolean;
  canReschedule?: boolean;
  /** MESITA-787 */
  guestNotify?: "call" | "app";
  guestConfirmedAt?: string | null;
  /** Place counter-offers the guest can accept in-app. */
  alternatives?: ReservationAlternative[];
  /** A change the place asked for that waits on the guest (MESITA-4073):
   *  the new time and/or size, already formatted. */
  pendingChange?: {
    /** The new time on the place's clock; absent when the time stays. */
    when?: string;
    /** The new party size; absent when the size stays. */
    partySize?: number;
    note?: string;
  };
};
