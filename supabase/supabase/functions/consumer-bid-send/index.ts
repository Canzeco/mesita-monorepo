// Supabase Edge Function — consumer-bid-send
//
// MESITA-6542 (Bids 1): a signed-in guest sends ONE bid for credits to the
// places they pick (pull only). Behind the `bids` flag: off, 404
// not_available. The rules are _shared/wallet/bid-guest.ts sendBid and the SQL
// wallet_bid_open: MX$200, MX$500 or MX$1,000 in pesos, US$20, 50, 100, 200
// or 500 in dollars (the places' currency, one per bid: MESITA-6773,
// bid-amounts.ts); bid_config.min_places
// (2) to max_places (20) places, each active, in MXN or USD, with its bids switch
// on and its Stripe account charging; one live bid per guest. The bonus
// starts at 50%, falls 1 point every 2 minutes down to 20%, reached as
// the bid ends, 1 hour after it was sent (MESITA-6777). Nothing is charged now: the card must be saved on the guest's own
// customer and its bank checks it for MX$0 (MESITA-6760, card-check.ts); it is
// charged off-session only when a place accepts (business-bid-accept, Bids 0
// MESITA-6541). The bonus lands 1 hour after a
// place accepts; the answer carries the line every bid screen shows.
//
// Body: { request_id: uuid (one per bid; a retry carries the same),
//         amount_cents: one of the currency's amounts, place_ids: uuid[],
//         currency?: "mxn" | "usd" (the one the amount was picked in;
//           absent: mxn, as every phone before MESITA-6773),
//         card_pm_id: pm_… (saved on the guest's customer),
//         show_profile?: boolean ("Makes places more likely to accept";
//           absent or false: the places read "Private guest") }
// Response: { ok: true, bid: { id, status: live, amount_cents, currency,
//   bonus_bps, bonus_cents, credit_cents, floor_bps, decay_bps_per_min,
//   created_at, expires_at, seconds_left, place_ids, show_profile, card_pm_id, … },
//   bonus_wait_line }
// Refusals: 400 bad_body (+field) | too_few_places (+min_places) · 401 sign_in · 404 not_available |
//   card_not_found · 409 paused | live_bid (+bid_id) | place_unavailable
//   (+place_ids) | mixed_currency (+place_ids: the places take two
//   currencies) | currency_mismatch (+currency: the places' own) | card_declined (the bank refused the card: use another) |
//   card_action_required (+client_secret, publishable_key: run the bank's
//   check, then send the same request_id again) · 503 payments not configured

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { capabilityRefusal } from "../_shared/core/capabilities.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { parseBidSend, sendBid } from "../_shared/wallet/bid-guest.ts";

serveJson("consumer-bid-send", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  // MESITA-7700: off, this door refuses before anything is read or charged.
  const off = await capabilityRefusal(ctx.admin, "payments");
  if (off) return off;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const input = parseBidSend(bodyRes.body);
  if (!input.ok) return json({ ok: false, code: "bad_body", field: input.field, error: input.error }, 400);

  return await sendBid(ctx.admin, ctx.user.id, input);
});
