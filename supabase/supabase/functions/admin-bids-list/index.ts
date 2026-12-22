// Supabase Edge Function — admin-bids-list
//
// MESITA-7662: Admin › Activity › Bids. Every bid, newest first, 50 a page,
// in the mode payments run in: where it went, each place's answer, who took
// it and the money of the one that won. Read-only. The `bids` flag does not
// gate it: staff read bids while bids are off.
//
// Body: { filter?: "all" | "waiting" | "accepted" | "ended" | "cancelled",
//         before?: { created_at, id } }   (the `next` of the page before)
// Response: { ok: true, bids: AdminBid[], next: { created_at, id } | null,
//             rules: { life_min: number | null, bonus_after_sec, fee_bps } }
//   AdminBid = { id, created_at, guest, size: "small" | "big" | null,
//     currency, amount_cents, bonus_bps, bonus_cents, credit_cents,
//     places_count,
//     state: waiting | accepting | accepted | ended | cancelled | failed,
//     accepted_by: place name | null,
//     seconds: sent → accepted, or sent → its end; null while it waits,
//     seconds_left,
//     fee_cents: wallet_purchases.application_fee_cents, null when no place
//       accepted; fee_collected: the charge carried it,
//     bonus_available_at, payment_intent, purchase_status,
//     places: [{ place_id, name, answer: accepted | not_now | card_declined |
//       no_answer | waiting, answered_at, seconds }] }
//   `ended` is a bid no place accepted in its time; `failed` one whose
//   Accept hit a declined card (listed under All only).
// Refusals: 401 · 403 (not a super_admin) · 400 (filter, before) · 500
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listAdminBids, readBidListRequest } from "../_shared/admin/bids-list.ts";

serveJson("admin-bids-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const request = readBidListRequest(await readJsonOr<unknown>(req, {}));
  if ("error" in request) return json({ ok: false, error: request.error }, 400);
  return listAdminBids(ctx.admin, request);
});
