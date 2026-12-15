// The refund ticket of a closed place (MESITA-7097). The place owes Mesita
// the face value of the credit its guests hold; Mesita pays each holder.
// Both are transfers made by hand, outside Mesita: this records them and
// moves no money. Never a Stripe refund: credit can be gifted, so the holder
// is often not the person whose card paid.
//
// Every rule is SQL's (admin_place_refund_open, admin_place_refund_update,
// 20270201180000_place_refund_ticket.sql). The callers, admin-place-refund-open
// and admin-place-refund-update, have already proved a super-admin.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { recordAdminOperatorEvent } from "../places/admin-operator-events.ts";
import { isUuid } from "../places/place-id.ts";

const REFUSALS: Record<string, string> = {
  bad_request: "Bad request",
  not_found: "Not found",
  place_open: "Close the place first",
  already_open: "This place already has a refund ticket in progress",
  purchase_in_flight: "A voucher here is still being paid. Try again when it settles.",
  bill_open: "A bill here is still open. Try again when it ends.",
  dispute_open: "A card dispute here is still open. Wait for the bank's answer.",
  nothing_owed: "No guest holds credit here: nothing to refund",
  not_open: "This ticket already moved on. Reload the page.",
  not_funded: "The place has to pay Mesita first",
  already_paid: "This guest is already paid",
  reference_required: "Write the transfer's reference (at most 200 characters)",
  note_required: "Write why the ticket is cancelled (at most 500 characters)",
};
const CONFLICTS = new Set([
  "place_open", "already_open", "purchase_in_flight", "bill_open", "dispute_open", "nothing_owed", "not_open", "not_funded", "already_paid",
]);
const ACTIONS = new Set(["place_paid", "guest_paid", "cancel"]);

function refuse(code: unknown): Response {
  const c = typeof code === "string" && REFUSALS[code] ? code : "bad_request";
  return json({ ok: false, code: c, error: REFUSALS[c] }, c === "not_found" ? 404 : CONFLICTS.has(c) ? 409 : 400);
}

export async function openPlaceRefund(
  admin: SupabaseClient,
  adminUser: { id: string },
  body: Record<string, unknown>,
  livemode: boolean,
): Promise<Response> {
  if (!isUuid(body.place_id)) return refuse("bad_request");
  const { data, error } = await admin.rpc("admin_place_refund_open", {
    p_place_id: body.place_id, p_livemode: livemode, p_admin: adminUser.id,
    p_note: typeof body.note === "string" ? body.note : null,
  });
  if (error) return json({ ok: false, error: `admin_place_refund_open: ${error.message}` }, 500);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) return refuse(res.code);
  await recordAdminOperatorEvent(admin, {
    verb: "edit", outcome: "succeeded", placeId: body.place_id, actorUserId: adminUser.id, source: "admin-place-refund-open",
    detail: { action: "open_place_refund", refund_id: res.refund_id, owed_cents: res.owed_cents, currency: res.currency, guests: res.guests },
  });
  return json(res);
}

export async function updatePlaceRefund(
  admin: SupabaseClient,
  adminUser: { id: string },
  body: Record<string, unknown>,
): Promise<Response> {
  const { refund_id: refundId, action, guest_id: guestId, text } = body;
  if (!isUuid(refundId) || typeof action !== "string" || !ACTIONS.has(action) || (action === "guest_paid" && !isUuid(guestId))) {
    return refuse("bad_request");
  }
  const { data, error } = await admin.rpc("admin_place_refund_update", {
    p_refund_id: refundId, p_action: action, p_admin: adminUser.id,
    p_guest_id: action === "guest_paid" ? guestId : null, p_text: typeof text === "string" ? text : null,
  });
  if (error) return json({ ok: false, error: `admin_place_refund_update: ${error.message}` }, 500);
  const res = (data ?? {}) as Record<string, unknown>;
  if (res.ok !== true) return refuse(res.code);
  await recordAdminOperatorEvent(admin, {
    verb: "edit", outcome: "succeeded", placeId: String(res.place_id), actorUserId: adminUser.id, source: "admin-place-refund-update",
    detail: { action: `place_refund_${action}`, refund_id: refundId, guest_id: action === "guest_paid" ? guestId : null, status: res.status },
  });
  return json(res);
}
