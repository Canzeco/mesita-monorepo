// Reservation entity. Booking metadata only — no money fields.

import type { TicketStatus } from "@/lib/ticket-status";

// The booking lifecycle the app renders. Derived from the DB row in
// lib/reservations-adapter.ts (reservationPhase) — never stored as-is:
//   created → booking → confirmed → passed, with cancelled / failed as exits.
export type ReservationState =
  | "created"
  | "booking"
  | "confirmed"
  | "passed"
  | "cancelled"
  | "failed";

type ReservationAlternative = {
  time: string;
  date?: string;
  note?: string;
};

export type ReservationItem = {
  id: string;
  projectId: string;
  placeName: string;
  placePhoto: string | null;
  when: string;
  partySize: number;
  state: ReservationState;
  /** The ONE status the row and the page show (MESITA-5282). */
  status: TicketStatus;
  stateNote?: string;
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
