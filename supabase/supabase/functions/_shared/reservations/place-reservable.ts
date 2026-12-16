// Does this place take reservations, and which number does Mesita dial?
// (MESITA-2156; one number, one switch, MESITA-3622)
//
// Reservations are received by phone (Pato). Two facts decide Reserve:
//   · the switch — `place_settings.reservations_enabled`, Business ›
//     Reservations' On/Off. Off only on an explicit false.
//   · a number — the Reservations phone (`reservation_target`), else
//     Google's (`phone`).
// Reserve is On only with both. `reservation_channel` decides nothing.
//
// And only at a listed place (MESITA-6605): archiving a place, or Google
// closing it (`paused`), leaves the switch and the number in place, so
// readReservable also asks that the place be `active` (GUEST_VISIBLE_STATE)
// and not closed (`closed_at`). Otherwise a stale place id booked, and the
// Reservationist rang a deleted business.
//
// packages/place-profile's isReservable (src/lib/place-profile-actions.ts)
// shows the Reserve tile on the same rule; the doors that count are
// consumer-reservation-create, consumer-reservation-update and
// agent-confirmer-reservation-confirm, since a stale tab or a direct call never
// sees the tile. The clients print `error` for any code they don't branch on.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { PLACE_ZONE_COLUMNS, placeZone } from "../core/local-time.ts";
import { GUEST_VISIBLE_STATE, readPlaces } from "../places/place-read.ts";

export const RESERVATIONS_OFF_CODE = "reservations_off";

export const RESERVATIONS_OFF_MESSAGE =
  "This place isn't taking reservations through Mesita right now.";

/** The place columns the rule reads (place_settings and places, through readPlaces). */
const RESERVABLE_COLUMNS = "reservations_enabled, reservation_target, phone";

export type ReservableRow = {
  reservations_enabled?: boolean | null;
  reservation_target?: string | null;
  phone?: string | null;
};

/** The places columns that say the place is still listed (MESITA-6605). */
export const LISTED_COLUMNS = "state, closed_at";

export type ListedRow = {
  state?: string | null;
  closed_at?: string | null;
};

/** The place is listed: active, as a guest sees it, and never closed. */
export function isListed(row: ListedRow | null | undefined): boolean {
  return row?.state === GUEST_VISIBLE_STATE && !row?.closed_at;
}

/**
 * Reads only whether the place is still listed; `error` on a failed read.
 * The place-side notice leg (offer_taken, offer_release, change_declined,
 * cancellation) gates on it, so a deleted business is never rung.
 */
export async function readListed(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ listed: boolean; error: string | null }> {
  const { data, error } = await readPlaces(admin, LISTED_COLUMNS, { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  if (error) return { listed: false, error: error.message };
  return { listed: isListed((data ?? null) as ListedRow | null), error: null };
}

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** The switch alone: off only on an explicit false. */
export function takesReservations(
  row: { reservations_enabled?: boolean | null } | null | undefined,
): boolean {
  return row?.reservations_enabled !== false;
}

/** The place's number for reservations: the Reservations phone, else Google's. */
export function reservationNumber(row: ReservableRow | null | undefined): string {
  return clean(row?.reservation_target) || clean(row?.phone);
}

/** Reserve is On: the switch is on AND there is a number to call. */
export function isReservable(row: ReservableRow | null | undefined): boolean {
  return takesReservations(row) && reservationNumber(row) !== "";
}

/** The number test mode rings instead of the place, or null in Production.
 *  Guest's phone rings the account's phone; an account with none rings the
 *  console's test number, so a test always rings someone (Pato, MESITA-7176). */
export function testTarget(
  t: { enabled: boolean; target: "number" | "guest"; number: string },
  guestPhone: string | null | undefined,
): { number: string | null; via: string } {
  if (!t.enabled) return { number: null, via: "" };
  if (t.target !== "guest") return { number: clean(t.number), via: "test-mode number" };
  const guest = clean(guestPhone);
  return guest
    ? { number: guest, via: "test mode: the guest's phone" }
    : { number: clean(t.number), via: "test mode: the test number, the guest has no phone" };
}

/**
 * Who the Booker dials at the place: the ticket's pinned number only while
 * the test line is on (`usePinned` — a pin from a test dial must not outlive
 * the test line, MESITA-4146), else the test target while testCall is on
 * (`testNumber` non-null: the test line, or the guest's own phone, named by
 * `testVia`; MESITA-4149), else the Reservations phone, else Google's.
 */
export function dialNumber(input: {
  ticketPhone?: string | null;
  /** Honor `ticketPhone` only while the test line is on. */
  usePinned?: boolean;
  testNumber?: string | null;
  testVia?: string;
  place?: ReservableRow | null;
}): { number: string; via: string } {
  const ticket = clean(input.ticketPhone);
  if (ticket && input.usePinned) return { number: ticket, via: "row" };
  if (input.testNumber != null) {
    return { number: clean(input.testNumber), via: input.testVia ?? "test-mode number" };
  }
  const target = clean(input.place?.reservation_target);
  if (target) return { number: target, via: "Reservations phone" };
  const phone = clean(input.place?.phone);
  return phone ? { number: phone, via: "Google phone" } : { number: "", via: "place has no number" };
}

/**
 * Reads the place and answers isListed AND isReservable; `error` on a failed
 * read. Create, reschedule, the a2 new-slot door and the booking call leg all
 * gate on it. The same
 * read carries the place's `hours` and `zone`, so the doors can judge the
 * requested time (_shared/reservations/reservation-hours.ts, MESITA-3953) without a second
 * query.
 */
export async function readReservable(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ reservable: boolean; error: string | null; hours: unknown; zone: string }> {
  const { data, error } = await readPlaces(admin, `${RESERVABLE_COLUMNS}, ${LISTED_COLUMNS}, hours, ${PLACE_ZONE_COLUMNS}`, { raw: true })
    .eq("id", placeId)
    .maybeSingle();
  const row = (data ?? null) as
    | (ReservableRow & ListedRow & { hours?: unknown; timezone?: unknown; lng?: unknown })
    | null;
  const zone = placeZone(row);
  if (error) return { reservable: false, error: error.message, hours: null, zone };
  return { reservable: isListed(row) && isReservable(row), error: null, hours: row?.hours ?? null, zone };
}
