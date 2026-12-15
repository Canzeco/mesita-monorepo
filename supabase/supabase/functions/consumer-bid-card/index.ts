// Supabase Edge Function — consumer-bid-card
//
// MESITA-6762: the guest changes the card on their own live bid, without
// cancelling it. The new card must be saved on the guest's own customer and
// its bank checks it for MX$0 (card-check.ts, the check Send runs) BEFORE
// anything moves: until the bank says yes the bid keeps its old card, and a
// refused card changes nothing. The swap is SQL wallet_bid_set_card, under
// the bid's row lock: a bid a place is already charging keeps its card.
// Nothing is charged here. Behind the `bids` flag.
//
// Body: { request_id: uuid (one per change; a retry carries the same),
//         bid_id: uuid, card_pm_id: pm_… (saved on the guest's customer) }
// Response: { ok: true, bid_id, card_pm_id }
// Refusals: 400 bad_body (+field) · 401 sign_in · 404 not_available |
//   not_found | card_not_found · 409 not_live (+status) | card_declined |
//   card_action_required (+client_secret, publishable_key: run the bank's
//   check, then send the same request_id again) · 503 payments not configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { changeBidCard, parseBidCard } from "../_shared/wallet/bid-guest.ts";

serveJson("consumer-bid-card", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const input = parseBidCard(bodyRes.body);
  if (!input.ok) return json({ ok: false, code: "bad_body", field: input.field, error: input.error }, 400);

  return await changeBidCard(ctx.admin, ctx.user.id, input);
});
