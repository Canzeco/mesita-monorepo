// The guest cancels their own reservation in the app:
// consumer-web-cancel-reservation's gates and reply (MESITA-5448).

import { json } from "../core/http.ts";
import type { OpenRequest } from "../core/request.ts";
import { cancelAsGuest } from "./agent-tools.ts";
import { slotHasPassed } from "./reservation-bounds.ts";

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

/** Cancels the guest's own ticket; idempotent on a cancelled one. */
export async function cancelOwnReservation(
  ctx: OpenRequest,
  id: string,
  reason: string,
  row: GuestCancelRow,
): Promise<Response> {
  const { env, admin } = ctx;
  if (row.state === "cancelled") {
    return json({ ok: true, already: true, reservation_id: id, state: "cancelled" });
  }
  // Once the slot's time has passed the call was spent (MESITA-4139). The
  // 4h list grace must not refund the ticket.
  if (slotHasPassed(row.reserved_at, Date.now())) {
    return json({ ok: false, error: "This reservation already happened." }, 409);
  }

  // A CONFIRMED table means the place is holding it — it must HEAR about the
  // cancel or this becomes a Mesita-made no-show (Docs › Reservations §B
  // leg 5). So does an open counter-offer: the place is holding its options
  // (MESITA-3630). Other pending tickets owe nothing: never ring a place to
  // cancel what it never agreed to.
  // ONE cancel write-shape for all four doors (app + a2/a3/a4 voice) —
  // cancelTicket owns it, including the run_id rotation that orphans any
  // mid-flight engine run. The cancel itself is done and instant; the
  // courtesy call is a background consequence.
  const res = await cancelAsGuest(
    admin,
    env,
    "consumer-web-cancel-reservation",
    { id, state: row.state, reported_verdict: row.reported_verdict, modification_of: row.modification_of },
    reason,
  );
  if (!res.ok) return json({ ok: false, error: res.error }, 500);

  return json({
    ok: true,
    cancelled: true,
    reservation_id: id,
    state: "cancelled",
    reference_code: row.reference_code ?? null,
    place_notified: res.placeNotified,
  });
}
