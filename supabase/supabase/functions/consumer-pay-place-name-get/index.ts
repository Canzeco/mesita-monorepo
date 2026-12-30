// Supabase Edge Function — consumer-pay-place-name-get
//
// MESITA-3526: the Pay QR door. A signed-out guest who scans a table QR
// lands on sign-in with `?next=/pay?place=<id>`; this read lets that screen
// say "Sign in to pay at <name>". Public (no session yet) and deliberately
// narrow: the place's name and whether Pay Bill is on there, nothing else.
// The anon client reads profiles, so the same RLS that gates the public
// catalog decides which places answer here; an unknown or hidden place
// answers name: null and checkout_ok: false, not a 404.
//
// MESITA-5732: `checkout_ok`, the Pay list's flag for ONE place. A search
// hit on Pay Bill is not in the loaded list, so the list asks here before it
// shows Pay. The rule is the list's (checkoutOk): the place is active, its
// Partner account is too (MESITA-7240) and Pay Bill is on. A failed switch read answers 500,
// never a flag on an unknown switch.
//
// Body: { place_id: uuid }
// Response: { ok: true, name: string | null, checkout_ok: boolean, web_pay: boolean }
//   web_pay (MESITA-8030, MESITA-8077): Pay Bill is on here, the flag
//   place_web_pay is on AND this place is one of app_config.web_places, for
//   the one-place web app. That app is gone (MESITA-8195): no client reads it.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { anonClient } from "../_shared/core/auth.ts";
import { webPayOn } from "../_shared/core/web-places.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readPlaces } from "../_shared/places/place-read.ts";
import { readPayBillClosed } from "../_shared/bills/pay-bill-refusals.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("consumer-pay-place-name-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const { data, error } = await readPlaces(anonClient(env), "name, state")
    .eq("id", placeId)
    .maybeSingle();
  if (error) return failWithRequestId("consumer-pay-place-name-get", "Couldn't read the place. Try again.", error, { step: "place_read" });

  const name = typeof data?.name === "string" && data.name.trim() ? data.name.trim() : null;
  // Only a place the public catalog shows is asked about: a hidden one
  // answers false without a switch read.
  if (!data) return json({ ok: true, name, checkout_ok: false, web_pay: false });
  try {
    const checkout_ok = data.state === "active" && (await readPayBillClosed(admin, placeId, paymentsLivemode())) === null;
    return json({ ok: true, name, checkout_ok, web_pay: checkout_ok && (await webPayOn(admin, placeId)) });
  } catch (err) {
    return failWithRequestId("consumer-pay-place-name-get", "Couldn't read the place. Try again.", err);
  }
});
