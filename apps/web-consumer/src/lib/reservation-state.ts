// One source of truth for how each reservation lifecycle phase looks and reads.
// Shared by the list card and the detail body so a reservation never wears
// two different faces. The phases themselves are derived in
// lib/reservations-adapter.ts (reservationPhase).

import {
  CalendarCheck,
  CheckCircle2,
  CircleSlash,
  Clock,
  PhoneCall,
  X,
} from "lucide-react";
import type { ReservationState } from "@/lib/reservation-types";

type ReservationStateMeta = {
  label: string;
  /** Pill styling — border + tint + text, semantic tokens only. */
  pillClass: string;
  Icon: typeof Clock;
  iconClass: string;
  /** Muted/struck treatment for the finished-and-not-happening phases. */
  spent: boolean;
  /** Fallback banner when the row carries no stateNote. Null when the pill
   *  already says it all (MESITA-3649: a note never restates the state). */
  banner: string | null;
};

const RESERVATION_STATE_META: Record<
  ReservationState,
  ReservationStateMeta
> = {
  created: {
    label: "Created",
    pillClass: "border-border bg-muted text-foreground",
    Icon: CalendarCheck,
    iconClass: "text-muted-foreground",
    spent: false,
    banner: "Mesita is about to call the place to book your table.",
  },
  booking: {
    label: "Booking",
    pillClass: "border-border bg-muted text-foreground",
    Icon: PhoneCall,
    iconClass: "text-muted-foreground",
    spent: false,
    banner:
      "We're booking this for you — you'll get the answer here as soon as the place replies.",
  },
  confirmed: {
    label: "Confirmed",
    pillClass: "border-border bg-muted text-foreground",
    Icon: CheckCircle2,
    iconClass: "text-muted-foreground",
    spent: false,
    banner: null,
  },
  passed: {
    label: "Passed",
    pillClass: "border-border bg-muted text-muted-foreground",
    Icon: Clock,
    iconClass: "text-muted-foreground",
    spent: true,
    banner: null,
  },
  cancelled: {
    label: "Cancelled",
    pillClass: "border-border bg-muted text-muted-foreground",
    Icon: X,
    iconClass: "text-muted-foreground",
    spent: true,
    banner: null,
  },
  failed: {
    // "Not confirmed" (MESITA-5215): the place never said yes; "Not booked"
    // read like the guest's own doing.
    label: "Not confirmed",
    pillClass: "border-border bg-muted text-foreground",
    Icon: CircleSlash,
    iconClass: "text-muted-foreground",
    spent: true,
    banner: null,
  },
};

/** The happy path, in order — the detail view renders it as a stepper. */
export const RESERVATION_FLOW: ReservationState[] = [
  "created",
  "booking",
  "confirmed",
  "passed",
];

export function stateMeta(state: ReservationState): ReservationStateMeta {
  return RESERVATION_STATE_META[state] ?? RESERVATION_STATE_META.created;
}
