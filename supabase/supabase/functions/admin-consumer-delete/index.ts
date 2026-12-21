// Supabase Edge Function — admin-consumer-delete
//
// MESITA-7377: an operator closes one guest's account from Admin › Objects ›
// Consumers. It is the guest's own close (consumer-account-delete), run by a
// super-admin: Mesita One ends at Stripe first, then history → soft close
// (deleted_at + auth tombstone), history-free → hard delete. Money and
// reservation history stay; nothing is refunded. One admin_operator_events row
// (verb edit, action consumer_close) names the admin and the guest. The work
// is _shared/admin/consumer-close.ts.
//
// Body:     { consumerId: uuid, confirmUnpaidRefund?: boolean }
// Response: { ok: true, id, mode: "soft" | "hard" }
//         | 400 bad_request | 401 signed out | 403 not a super-admin
//         | 404 not_found | 410 account_deleted
//         | 409 is_admin | runs_a_place | test_guest
//         | 409 unpaid_refund { refunds, refund_ids } until confirmUnpaidRefund
//         | 502/503 Mesita One could not be ended at Stripe

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { handleAdminConsumerClose } from "../_shared/admin/consumer-close.ts";

serveJson("admin-consumer-delete", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await handleAdminConsumerClose(ctx.admin, ctx.user, bodyRes.body);
});
