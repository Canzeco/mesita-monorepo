// Supabase Edge Function — service-bill-get
//
// MESITA-4823 (waiter-led pay): the waiter's poll. The guest's photo and first
// name (MESITA-4878: the waiter checks it is their guest), and what to collect
// from the moment the bill is sent (MESITA-4889).
//
// Body: { bill_id, place_id, staff_token }
// Response: { ok: true, bill: { id, state, version, currency, bill_cents, tip_cents,
//             credit_cents, outside_bill_cents, outside_cents,
//             expires_at, deadline_at, test_mode, waiter_ready, took_cents, left_by, ended_by },
//             place: { id, name }, guest_photo, guest_name, guest_age, guest_sex, server_time }
//   deadline_at / ended_by (MESITA-5236): the ticket's 10-minute clock and who ended it.
//   bill.ticket_status, bill.cancel_reason (MESITA-5543): the bill's status in
//   the ticket catalog (in_progress | completed | cancelled) and, on a
//   cancelled one, why (the catalog's VISIT_CANCEL_REASONS key); else null.
//   `state` stays the handshake's step.
//   guest_check (MESITA-5271): the place asks "Is this your guest?" before the
//   bill (Business › Visit Checkout); Off by default.
//   403 scan_needed · 404 gone

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { readPayBillGrace } from "../_shared/wallet/money-config.ts";
import { billStaff, readBill, seeBill, staffBillView } from "../_shared/bills/pay-bill.ts";
import { readSettings } from "../_shared/business/payments.ts";

serveJson("service-bill-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  if (!isUuid(body.bill_id)) return json({ ok: false, code: "bad_request", error: "That is not a bill" }, 400);

  try {
    const staff = await billStaff(env.serviceKey, body, Date.now());
    if (!staff) return json({ ok: false, code: "scan_needed", error: "Scan the guest's QR again" }, 403);
    let bill = await readBill(admin, body.bill_id);
    if (!bill || bill.place_id !== staff.placeId) return json({ ok: false, code: "gone", error: "This bill is gone" }, 404);
    // MESITA-5230: this poll is the waiter being here; a guest gone a minute ends it.
    // MESITA-5236: and a ticket past its clock ends here too.
    // MESITA-5715: the grace is the one saved on Admin › Offers, read once for this poll.
    const grace = await readPayBillGrace(admin);
    if (!bill.ended_by && !bill.left_by && ["open", "sent", "declined", "accepted"].includes(bill.status)) bill = await seeBill(admin, bill, "waiter", grace);
    const [placeRes, guest, settings] = await Promise.all([
      readVoucherPlace(admin, bill.place_id),
      admin.from("consumers").select("avatar_url, first_name, birth_year, sex").eq("id", bill.consumer_id).maybeSingle(),
      readSettings(admin, bill.place_id),
    ]);
    if (!placeRes.ok) throw new Error(placeRes.error);
    const g = guest.data as { avatar_url: string | null; first_name: string | null; birth_year: number | null; sex: string | null } | null;
    const photo = g?.avatar_url ?? null;
    return json({
      ok: true,
      server_time: new Date().toISOString(),
      bill: staffBillView(bill, Date.now(), grace),
      place: { id: bill.place_id, name: placeRes.place?.name ?? null },
      guest_photo: typeof photo === "string" && photo.startsWith("https://") ? photo : null,
      guest_name: g?.first_name?.trim() || null,
      // MESITA-4890: "Is this your guest?" reads them; the year stays here.
      guest_age: g?.birth_year ? new Date().getUTCFullYear() - g.birth_year : null,
      guest_sex: g?.sex === "female" || g?.sex === "male" ? g.sex : null,
      guest_check: settings.guest_check,
    });
  } catch (err) {
    return failWithRequestId("service-bill-get", "Couldn't read the bill. Try again.", err);
  }
});
