// The guest cancels their own reservation in the app:
// consumer-reservation-cancel's gates and reply (MESITA-5448).

import { json } from "../core/http.ts";
import type { OpenRequest } from "../core/request.ts";
import { cancelAsGuest, cancelRefusalReply } from "./agent-tools.ts";
import {
  offerOpen,
  type OfferTicket,
  pendingUntil,
} from "./reservation-negotiation.ts";
import { placeZoneOf } from "./reservation-confirm.ts";
import { placeZone } from "../core/local-time.ts";

/** The owned ticket's columns a cancel reads. */
export type GuestCancelRow = {
  id: string;
  state: string;
  reserved_at: string;
  consumer_id: string;
  reference_code: string | null;
  reported_verdict: string | null;
  modification_of: string | null;
  attempts_state: string | null;
  alternatives: unknown;
  place_id: string | null;
};

export const GUEST_CANCEL_COLUMNS =
  "id, state, reserved_at, consumer_id, reference_code, reported_verdict, modification_of, attempts_state, alternatives, place_id";

/** When the guest's cancel door closes: at the ticket's time, or, while the
 *  place's counter-offer is open, at that offer's deadline when it is later
 *  (MESITA-5917): the place still holds the times it offered, and the cancel
 *  tells it to free them. The list reads the same line as Pending. */
export function guestCancelUntil(row: OfferTicket, zone: string): string {
  if (!offerOpen(row)) return row.reserved_at;
  const until = pendingUntil(row, zone);
  return Number.isFinite(until.getTime())
    ? until.toISOString()
    : row.reserved_at;
}

/** guestCancelUntil for any guest door, app or voice (a2/a3): only an open
 *  counter-offer needs the place's zone, so only it reads it. */
export async function guestCancelUntilOf(
  admin: OpenRequest["admin"],
  row: OfferTicket & { place_id: string | null },
): Promise<string> {
  if (!offerOpen(row)) return row.reserved_at;
  const zone = row.place_id
    ? await placeZoneOf(admin, row.place_id)
    : placeZone(null);
  return guestCancelUntil(row, zone);
}

/** Cancels the guest's own ticket; idempotent on a cancelled one, 409 on a
 *  final one or one whose time has passed (MESITA-5919). */
export async function cancelOwnReservation(
  ctx: OpenRequest,
  id: string,
  reason: string,
  row: GuestCancelRow,
): Promise<Response> {
  const { env, admin } = ctx;
  // An open counter-offer keeps the door open until its deadline
  // (MESITA-5917); only it needs the place's zone.
  const cancel_until = await guestCancelUntilOf(admin, row);
  // A CONFIRMED table means the place is holding it — it must HEAR about the
  // cancel or this becomes a Mesita-made no-show (docs/reservations/
  // paths-end-to-end.md). So does an open counter-offer: the place is holding its options
  // (MESITA-3630). Other pending tickets owe nothing: never ring a place to
  // cancel what it never agreed to.
  // ONE cancel write-shape for all four doors (app + a2 and a3's guest and
  // place lanes by voice; a4 merged into a3, MESITA-3974) —
  // cancelTicket owns it, including the run_id rotation that orphans any
  // mid-flight engine run, and the compare-and-swap that lands only on a
  // live ticket. The gate (cancelled → already; final or past → 409; the
  // 4h list grace never refunds a spent ticket, MESITA-4139) is
  // cancelAsGuest's. The cancel itself is done and instant; the courtesy
  // call is a background consequence.
  const res = await cancelAsGuest(
    admin,
    env,
    "consumer-reservation-cancel",
    {
      id,
      state: row.state,
      reserved_at: row.reserved_at,
      cancel_until,
      reported_verdict: row.reported_verdict,
      modification_of: row.modification_of,
    },
    reason,
  );
  if (res.kind !== "cancelled") {
    return cancelRefusalReply(res, { reservation_id: id, state: "cancelled" })!;
  }

  return json({
    ok: true,
    cancelled: true,
    reservation_id: id,
    state: "cancelled",
    reference_code: row.reference_code ?? null,
    place_notified: res.noticeArmed,
  });
}
