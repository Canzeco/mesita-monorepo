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
//             place: { id, name }, guest_photo, guest_name, guest_check, server_time }
//   deadline_at / ended_by (MESITA-5236): the ticket's 10-minute clock and who ended it.
//   bill.topic (MESITA-5740): the bill's public Realtime topic
//   bill:<channel_key> while the bill runs and the flag bill_realtime is on,
//   else null. An event on it means "read me again"; this read decides.
//   bill.ticket_status, bill.cancel_reason (MESITA-5543): the bill's status in
//   the ticket catalog (in_progress | completed | cancelled) and, on a
//   cancelled one, why (the catalog's VISIT_CANCEL_REASONS key); else null.
//   `state` stays the handshake's step.
//   guest_check (MESITA-5727): always true. Every checkout asks the waiter "Is
//   this your guest?" with the guest's photo and first name before the bill;
//   no place switch decides it any more. The age and sex are not sent.
//   bill.code_step, bill.waiter_name (MESITA-5773): the waiter-code step.
//   off while the flag waiter_codes is off; on, needed (type the code before
//   Send), done (with the code's name in waiter_name) or no_codes (the place
//   holds no active code: ask the owner to create waiter codes).
//   bill.story (MESITA-5960): the Receipt's "Posted a Story" tick while the
//   flag story_reward is on: { state: can | done, amount_cents, available_at }
//   on a paid MXN bill whose place has a Story Reward (can, within 3 hours of
//   the bill closing) or that earned it (done); else null.
//   away (MESITA-5940): { away: true } with the key is the waiter's screen
//   leaving (a locked phone) with the bill live: the waiter is stamped seen and
//   their silence excused for the lock allowance (pay_bill_away). Answers
//   { ok: true, away_until } and nothing else.
//   403 scan_needed · 404 gone

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { readPayBillGrace } from "../_shared/wallet/money-config.ts";
import { readBillStory } from "../_shared/bills/story-reward.ts";
import { awayBill, billStaff, liveBillTopic, readBill, readBillCode, seeBill, staffBillView } from "../_shared/bills/pay-bill.ts";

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
    if (body.away === true) return json({ ok: true, away_until: await awayBill(admin, bill.id, "waiter") });
    // MESITA-5230: this poll is the waiter being here; a guest gone a minute ends it.
    // MESITA-5236: and a ticket past its clock ends here too.
    // MESITA-5715: the grace is the one saved on Admin › Offers, read once for this poll.
    const grace = await readPayBillGrace(admin);
    if (!bill.ended_by && !bill.left_by && ["open", "sent", "declined", "accepted"].includes(bill.status)) bill = await seeBill(admin, bill, "waiter", grace);
    const [placeRes, guest, topic, code, story] = await Promise.all([
      readVoucherPlace(admin, bill.place_id),
      admin.from("consumers").select("avatar_url, first_name").eq("id", bill.consumer_id).maybeSingle(),
      // MESITA-5740: the bill's Realtime topic while it runs and the flag is on.
      liveBillTopic(admin, bill, Date.now()),
      // MESITA-5773: the waiter-code step, `off` while the flag is off.
      readBillCode(admin, bill),
      // MESITA-5960: the Receipt's Story tick, null while the flag is off.
      readBillStory(admin, bill, Date.now()),
    ]);
    if (!placeRes.ok) throw new Error(placeRes.error);
    const g = guest.data as { avatar_url: string | null; first_name: string | null } | null;
    const photo = g?.avatar_url ?? null;
    return json({
      ok: true,
      server_time: new Date().toISOString(),
      bill: { ...staffBillView(bill, Date.now(), grace, topic, code), story },
      place: { id: bill.place_id, name: placeRes.place?.name ?? null },
      guest_photo: typeof photo === "string" && photo.startsWith("https://") ? photo : null,
      guest_name: g?.first_name?.trim() || null,
      // MESITA-5727: on every checkout; the photo and the first name are all it shows.
      guest_check: true,
    });
  } catch (err) {
    return failWithRequestId("service-bill-get", "Couldn't read the bill. Try again.", err);
  }
});
