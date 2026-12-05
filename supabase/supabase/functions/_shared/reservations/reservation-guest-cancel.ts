// The guest cancels their own reservation in the app:
// consumer-reservation-cancel's gates and reply (MESITA-5448).

import { json } from "../core/http.ts";
import type { OpenRequest } from "../core/request.ts";
import { cancelAsGuest, cancelRefusalReply } from "./agent-tools.ts";

/** The owned ticket's columns a cancel reads. */
export type GuestCancelRow = {
  id: string;
  state: string;
  reserved_at: string;
  consumer_id: string;
  reference_code: string | null;
  reported_verdict: string | null;
  modification_of: string | null;
};

export const GUEST_CANCEL_COLUMNS =
  "id, state, reserved_at, consumer_id, reference_code, reported_verdict, modification_of";

/** Cancels the guest's own ticket; idempotent on a cancelled one, 409 on a
 *  final one or one whose time has passed (MESITA-5919). */
export async function cancelOwnReservation(
  ctx: OpenRequest,
  id: string,
  reason: string,
  row: GuestCancelRow,
): Promise<Response> {
  const { env, admin } = ctx;
  // A CONFIRMED table means the place is holding it — it must HEAR about the
  // cancel or this becomes a Mesita-made no-show (Docs › Reservations §B
  // leg 5). So does an open counter-offer: the place is holding its options
  // (MESITA-3630). Other pending tickets owe nothing: never ring a place to
  // cancel what it never agreed to.
  // ONE cancel write-shape for all four doors (app + a2/a3/a4 voice) —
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
