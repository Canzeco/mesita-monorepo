// Supabase Edge Function — consumer-place-create-get
//
// MESITA-5180: the paid add's return screen and its pricing.
//   {} | { google_place_id } → { ok, paid, price_cents, currency: "usd",
//                                (MESITA-6390: + flow_id, the add flow, when
//                                the body sent its own `flow_id` or asked
//                                `start_flow: true`; a paid answer writes
//                                tier_shown on it, a free one add_started.
//                                A body with neither writes nothing.)
//                                (MESITA-6354: Admin › Pricing's prices, one
//                                per product in every country, MESITA-6388;
//                                google_place_id is accepted and ignored,
//                                MESITA-6405)
//                                no_refund: { en, es } }: no_refund is
//                                the checkout lines' place_no_refund
//                                (MESITA-5670), its default with none stored.
//                                Always options: [{ plan: 0, place_cents,
//                                plan_cents: 0, total_cents, currency,
//                                recommended: true }]: the place only
//                                (MESITA-7219; a list, for the apps
//                                already installed)
//   { row_id }               → the caller's own row, advanced first: open →
//                              paid when Stripe says paid, paid → creating
//                              with the create run past the answer (H2)
//   { row_id, cancel: true } → Checkout's cancel return: the session and the
//                              row expire (or the row moves to paid if
//                              Stripe completed it, F12)
// Row answer: { ok, status, amount_cents, currency: "usd", name, place: { id, slug } | null,
//   plan?: { tier: 1 | 2, status, place_cents, plan_cents, renews? } } (plan only on a
//   row that bought one; its status: pending → granted, or refunded when the
//   plan could not start). A created row's owed plan is started past the answer.
// Another guest's row, or none, is 404 `not_found`. Rows of the other Stripe
// mode are read, never moved (C2).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { placeCreatePricing } from "../_shared/places/place-create-checkout.ts";
import { NOT_FOUND, pollPlaceCreateRow } from "../_shared/places/place-create-poll.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "../_shared/places/place-create-store.ts";

serveJson("consumer-place-create-get", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.row_id === undefined || body.row_id === null) {
    // MESITA-6405: one price in every country; a google_place_id changes nothing.
    return json(await placeCreatePricing(admin, { userId: user.id, sentFlowId: body.flow_id, startFlow: body.start_flow === true }));
  }
  if (!isUuid(body.row_id)) return json(NOT_FOUND, 404);

  const db = supabasePlaceCreateDb(admin);
  const places = supabasePlaceDeps(admin);
  const row = await db.get(body.row_id);
  // Only the caller's own rows; a stranger's answers exactly like none.
  if (!row || row.consumer_id !== user.id) return json(NOT_FOUND, 404);
  return await pollPlaceCreateRow(db, places, row, { cancel: body.cancel === true });
});
