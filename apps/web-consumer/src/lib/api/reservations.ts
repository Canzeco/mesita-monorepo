import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";
import { invalidateCached } from "@/lib/screen-cache";

// The kept lists a reservation write makes stale (MESITA-3014).
export const RESERVATIONS_KEY = "reservations";
export const NOTIFICATIONS_KEY = "notifications";

/** A reservation write: once it lands, Me's lists and Home's badges read again. */
function afterWrite<T>(write: Promise<T>): Promise<T> {
  return write.then((result) => {
    invalidateCached(RESERVATIONS_KEY);
    invalidateCached(NOTIFICATIONS_KEY);
    // Home's badges: LIVE_RESERVATIONS_KEY, whose module imports this one.
    invalidateCached("live-reservations");
    return result;
  });
}

// Booking through the Reservationist. The EF writes a pending reservation row
// and (server-side) fires the outbound call to the place — the client just
// collects the params and shows the pending state.

type CreatedReservation = {
  reservation: {
    id: string;
    reserved_at: string;
    party_size: number;
    state: string;
    notes: string | null;
  };
  /** Whether the outbound-call trigger was accepted (best-effort; not required). */
  call_triggered?: boolean;
  /** True when this request_id already made the ticket (MESITA-3619). */
  replayed?: boolean;
};

type GuestNotify = "call" | "app";

type PlaceAlternative = {
  time: string;
  date?: string;
  note?: string;
};

export function apiCreateReservation(
  client: SupabaseClient,
  args: {
    /** place_profiles.id == places.id — the place being booked. */
    projectId: string;
    /** ISO 8601 instant (built with an explicit MX offset by the caller). */
    reservedAt: string;
    partySize: number;
    notes?: string;
    /** MESITA-787 — default "call". */
    guestNotify?: GuestNotify;
    /** The name the table is booked under (MESITA-3607). */
    firstName: string;
    lastName: string;
    /** One uuid per Reserve request; a retry reuses it and gets the same
     *  ticket back (MESITA-3619). */
    requestId?: string;
    /** MESITA-3957: minutes either side the agent may take alone. */
    timeWindowMinutes?: 0 | 30 | 60;
    /** MESITA-3957: where the guest wants to sit. */
    seating?: "any" | "inside" | "outside" | "bar";
    /** MESITA-4187: how a CONFIRMED table reaches the guest — the app, or
     *  the app and a2's call. */
    confirmNotify?: "app" | "call";
    /** MESITA-5295: the callback number typed on the You step, "+52…";
     *  "" = none (no call to the guest). Omitted = the profile's. */
    callbackPhone?: string;
  },
): Promise<CreatedReservation> {
  const notes = args.notes?.trim();
  return afterWrite(
    invokeEF<CreatedReservation>(
      client,
      "consumer-reservation-create",
      {
        project_id: args.projectId,
        reserved_at: args.reservedAt,
        party_size: args.partySize,
        ...(notes ? { notes } : {}),
        consumer_notify: args.guestNotify === "app" ? "app" : "call",
        first_name: args.firstName.trim(),
        last_name: args.lastName.trim(),
        ...(args.requestId ? { request_id: args.requestId } : {}),
        ...(args.timeWindowMinutes !== undefined ? { time_window_minutes: args.timeWindowMinutes } : {}),
        ...(args.seating ? { seating: args.seating } : {}),
        ...(args.confirmNotify ? { confirm_notify: args.confirmNotify } : {}),
        ...(args.callbackPhone !== undefined ? { consumer_phone: args.callbackPhone } : {}),
      },
      "Couldn't create the reservation",
    ),
  );
}

/** consumer-reservation-confirm's answer to a repeat pick of the time
 *  already confirmed (supabase/.../reservations/reservation-answer.ts
 *  ALREADY_CONFIRMED_CODE; change them together). */
const ALREADY_CONFIRMED_CODE = "already_confirmed";

/** Accept confirmation or a place alternative without an a2 call (MESITA-787). */
export function apiConfirmReservation(
  client: SupabaseClient,
  args: {
    reservationId: string;
    newDate?: string;
    newTime?: string;
  },
): Promise<{ guest_confirmed: boolean; confirmed_on_the_spot?: boolean }> {
  return afterWrite(
    invokeEF<{ guest_confirmed: boolean; confirmed_on_the_spot?: boolean }>(
      client,
      "consumer-reservation-confirm",
      {
        reservation_id: args.reservationId,
        ...(args.newDate ? { new_date: args.newDate } : {}),
        ...(args.newTime ? { new_time: args.newTime } : {}),
      },
      "Couldn't confirm the reservation",
    ).catch((e: unknown) => {
      // A second tap on the time the first tap confirmed: the table is
      // there, so the guest sees it confirmed, not an error (MESITA-5944).
      if (e instanceof EFError && e.code === ALREADY_CONFIRMED_CODE) {
        return { guest_confirmed: true, confirmed_on_the_spot: true };
      }
      throw e;
    }),
  );
}

/** Accept or decline the change the place asked for (MESITA-4073). A
 *  decline keeps the original table and Mesita tells the place. */
export function apiAnswerReservationChange(
  client: SupabaseClient,
  args: { reservationId: string; accept: boolean },
): Promise<{ change: "accepted" | "declined" }> {
  return afterWrite(
    invokeEF<{ change: "accepted" | "declined" }>(
      client,
      "consumer-reservation-confirm",
      { reservation_id: args.reservationId, change: args.accept ? "accept" : "decline" },
      args.accept ? "Couldn't accept the change" : "Couldn't decline the change",
    ),
  );
}

// Which slice of the caller's bookings to list. "upcoming" = pending |
// confirmed; "past" = the terminal states; "all" leaves it unfiltered.
type ReservationScope = "upcoming" | "past" | "all";

// One row from consumer-reservations-list: booking metadata joined with
// the place summary. No money fields.
export type EFReservationRow = {
  id: string;
  reserved_at: string;
  party_size: number;
  state:
    | "pending"
    | "confirmed"
    | "declined"
    | "cancelled"
    // Engine outcomes: the place never answered / the call ended unclear.
    | "unreachable"
    | "unresolved";
  /** The reservation's 8-digit reference code (null only on pre-code rows). */
  reference_code: string | null;
  /** Run state — the app reads these to tell `created` from `booking`. */
  attempts_state: string | null;
  /** When leg 1 is parked (`attempts_state=scheduled`), the next dial time. */
  next_attempt_at?: string | null;
  call_attempts: number | null;
  notes: string | null;
  confirmed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  /** MESITA-787 — whether a2 may ring the guest. */
  consumer_notify?: GuestNotify | null;
  consumer_confirmed_at?: string | null;
  alternatives?: PlaceAlternative[] | string[] | null;
  /** The name the table is under (MESITA-3607); the list EF fills a null
   *  with the guest's profile name (MESITA-3609). */
  guest_first_name?: string | null;
  guest_last_name?: string | null;
  /** What the place set and a1 accepted for the guest on a confirmed table:
   *  a table time limit, a tolerance (MESITA-4076). In the place's words,
   *  usually Spanish. Older EFs omit it. */
  confirmed_terms?: string | null;
  /** A change the place asked for on Mesita's line (MESITA-4073): the table
   *  keeps its own time and size until the guest accepts. */
  change_state?: "none" | "proposed" | "accepted" | "declined" | "expired" | null;
  change_reserved_at?: string | null;
  change_party_size?: number | null;
  change_note?: string | null;
  change_expires_at?: string | null;
  /** Who cancelled (MESITA-5282): the guest, or the place. */
  cancelled_by?: "consumer" | "business" | "agent" | null;
  /** Set while a confirmed table is being moved: the table it replaces. */
  modification_of?: string | null;
  /** The reservation's status from the ticket catalog (MESITA-5546): pending ·
   *  calling · confirmed · declined · cancelled · expired · completed. Absent
   *  from an older answer: the catalog's mapper reads the row then. */
  ticket_status?: string | null;
  /** The instant a pending reservation stops waiting (MESITA-5917): its time,
   *  or an open counter-offer's deadline when that is later. Null on any
   *  other state; absent from an older answer. */
  pending_until?: string | null;
  place: {
    id: string;
    slug: string | null;
    name: string | null;
    category: string | null;
    photos: string[] | null;
    address: string | null;
    /** The place's IANA zone (MESITA-3626); older EFs omit it. */
    timezone?: string | null;
    /** The place's weekly hours (MESITA-3953); older EFs omit them. */
    hours?: unknown;
  } | null;
};

/**
 * Cancel the caller's own reservation. Idempotent server-side; a slot that
 * already passed is refused (there's nothing left to call off).
 */
export function apiCancelReservation(
  client: SupabaseClient,
  args: { reservationId: string; reason?: string },
): Promise<{ cancelled?: boolean; already?: boolean }> {
  const reason = args.reason?.trim();
  return afterWrite(
    invokeEF<{ cancelled?: boolean; already?: boolean }>(
      client,
      "consumer-reservation-cancel",
      { reservation_id: args.reservationId, ...(reason ? { reason } : {}) },
      "Couldn't cancel the reservation",
    ),
  );
}

/**
 * Reschedule (or resize) the caller's own reservation. New terms send the
 * reservation back to `booking` and Mesita calls the place again.
 */
export function apiUpdateReservation(
  client: SupabaseClient,
  args: {
    reservationId: string;
    /** ISO 8601 instant with an explicit MX offset. */
    reservedAt?: string;
    partySize?: number;
    notes?: string;
  },
): Promise<{ updated: boolean; call_started?: boolean }> {
  return afterWrite(
    invokeEF<{ updated: boolean; call_started?: boolean }>(
      client,
      "consumer-reservation-update",
      {
        reservation_id: args.reservationId,
        ...(args.reservedAt ? { reserved_at: args.reservedAt } : {}),
        ...(typeof args.partySize === "number"
          ? { party_size: args.partySize }
          : {}),
        ...(args.notes !== undefined ? { notes: args.notes } : {}),
      },
      "Couldn't update the reservation",
    ),
  );
}

export function apiListReservations(
  client: SupabaseClient,
  args: { scope?: ReservationScope; limit?: number; id?: string } = {},
): Promise<{ reservations: EFReservationRow[] }> {
  return invokeEF<{ reservations: EFReservationRow[] }>(
    client,
    "consumer-reservations-list",
    {
      ...(args.scope ? { scope: args.scope } : {}),
      ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
      ...(args.id ? { id: args.id } : {}),
    },
    "Couldn't load your reservations",
  );
}
