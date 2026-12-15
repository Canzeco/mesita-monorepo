// Supabase Edge Function — consumer-notifications-list
//
// Authenticated. Returns the caller's Me › Notifications rows, newest first:
// the reservation updates _shared/reservations/reservation-notification.ts writes (kind
// 'reservation' | 'booking', payload place_name / place_photo_url) and the
// credit_ready rows wallet_notify_ready_credit_rows writes when Pending credit
// turns Available (MESITA-3293), and the credit_arrived row wallet_credit_purchase
// writes once per voucher purchase (MESITA-5757), and the bill_paid row pay_bill_pay
// writes once per paid bill (MESITA-5809), plus ticket_ended, premier_renewal,
// premier_renewal_failed, premier_ended and premier_take_over: the kinds are
// CONSUMER_NOTIFICATION_KINDS (_shared/reservations/reservation-notification.ts),
// which names each one's writer. The EF's name predates the screen.
//
// Body: { limit?: number }  // optional; a number is cut to a whole 1..100, anything else is 100
// Response: { ok: true, notifications: [{ id, consumer_id, kind, payload, created_at }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJsonOr, readLimit, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { CONSUMER_NOTIFICATION_KINDS } from "../_shared/reservations/reservation-notification.ts";

type Body = {
  limit?: number;
};

serveJson("consumer-notifications-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const consumerId = user.id;

  const body = await readJsonOr<Body>(req, {});
  const limit = readLimit(body.limit, 100, 100);

  const { data, error } = await admin
    .from("consumer_notifications")
    .select("id, consumer_id, kind, payload, created_at")
    .eq("consumer_id", consumerId)
    .in("kind", [...CONSUMER_NOTIFICATION_KINDS])
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return failWithRequestId("consumer-notifications-list", "Couldn't load your notifications. Try again.", error, { step: "notifications_read" });

  return json({ ok: true, notifications: data ?? [] });
});
