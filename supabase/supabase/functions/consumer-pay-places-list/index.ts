// Supabase Edge Function — consumer-pay-places-list
//
// MESITA-3457: the Pay tab's list. Every active Mesita place (MESITA-4986:
// All places is the catalog, a missing offer is 0%), plus a closed place
// where the guest holds credit, where a bill can be paid outside
// (`outside_ok`) or where there are offers, nearest first (MESITA-3536).
// Which places are listed, the radius and the cap are
// _shared/bills/pay-places.ts. MESITA-4708: no `card_ok` or `card_min_cents` (no
// card for a bill).
// consumer-bill-answer is unchanged: this only lists.
//
// The location is used for distance and dropped: never stored, never
// logged, and neither is the body.
//
// Body: { lat?: number, lng?: number } (the client rounds to 3 decimals)
// Response: { ok: true, places: [{ place_id, name, photo, address, marks: { tier, mesita_pay },
//             distance_m | null, currency, available_cents,
//             pending_cents, outside_ok, checkout_ok, test_mode,
//             paid_recent: { payment_id, total_cents, paid_at } | null,
//             offers_ok, credits_ok, vouchers_on_sale, preview_voucher,
//             offers: { sell, cashback_pct, cashback_flat, voucher_pct,
//             voucher_cents (each one's price, when read), welcome_pct, returning_pct } }] }
//   MESITA-5134: vouchers_on_sale = a voucher switched on, Stripe charging and
//   sales not paused (the Prepay columns show only then; the Credits Limit is
//   the buy door's); offers.sell = the voucher keys THIS guest can buy here
//   (never Welcome: gone for the MVP, MESITA-6212); preview_voucher =
//   PREVIEW_ORDER's first of them.
//   MESITA-4748: welcome_pct | returning_pct, the two Back lines apart, for
//   the Pay Bill sheet's two boxes.
//   credits_ok = Loyalty Cards On at an active place (the place takes Mesita
//   credit).
//   MESITA-5134: offers_ok = any offer on (Cashback or a voucher) at an active place;
//   MESITA-4698: was Loyalty Cards On at an active place (cashback,
//   and vouchers where sold): Pay's Get Offers lists these.
//   visit_line = returning, always: Cashback is one line (MESITA-5124);
//   welcome_pct is always null. Older guest apps still read both.
//   MESITA-4519: offers is what Home's and the place screen's offer slides
//   read (withVouchersUpTo), so each Pay card carries the same carousel.
//   available_cents is spendable now (Available minus held credit).
//   outside_ok = Cash Payments on at an active place (the bill can be paid
//   outside; MESITA-5464: no waiter code needed). An outside-only place
//   carries no Mesita Payments mark.
//   MESITA-5732: checkout_ok = Pay Bill is on at the place: it is active,
//   its Commerce account is too (MESITA-7240) and neither Mesita (`admin_pay_off`) nor the owner (Pay Bill off)
//   switched it off, the rule service-bill-open opens a bill by
//   (checkoutOk). With door "pay"
//   every place comes back, those places first (MESITA-7257). A search hit
//   asks consumer-pay-place-name-get for the same flag.
//   MESITA-5263: batch = the Paypage Inorganic lane's Batch size (Admin ›
//   Discovery › Lanes): how many places Pay Bill and Buy Credits show at
//   once; the list adds the next batch as the guest scrolls. Every place
//   still comes back (search reads them all).
//   MESITA-5312: Body may add { door: "pay" | "credits", offset?: number }.
//   With a door the answer is ONE page: `batch` = that door's lane (Pay Bill
//   Inorganic `pay`, Buy Credits Inorganic `credits`), `places` = that many
//   from `offset` in the door's order (orderForDoor), `next_offset` = where
//   the next page starts or null. Offers are read for that page only.
//   Without a door: the whole list, as before (older phone builds).
//   MESITA-5323: with a door, `q` (2+ characters) pages only the places whose
//   name contains it (the phone's in-list search).
//   401 sign_in · 400 bad_location (+field; the client asks again without
//   one) · 500 with request_id.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readDoor, readLocation, readOffset, readQuery } from "../_shared/bills/pay-places.ts";
import { listPayPlaces } from "../_shared/bills/pay-places-read.ts";

serveJson("consumer-pay-places-list", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to pay" });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;

  const body = await readJsonOr<Record<string, unknown>>(req, {});
  const loc = readLocation(body);
  if (!loc.ok) return json({ ok: false, code: "bad_location", field: loc.field, error: `${loc.field} is not a coordinate` }, 400);

  return await listPayPlaces(admin, userId, { coords: loc.coords, door: readDoor(body), offset: readOffset(body), query: readQuery(body) });
});
