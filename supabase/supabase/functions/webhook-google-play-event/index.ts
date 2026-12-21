// Supabase Edge Function — webhook-google-play-event
//
// MESITA-7583: Google Play's Real-time developer notifications, pushed by a
// Pub/Sub subscription. A voided purchase ends the Premier year or marks the
// add, as a Stripe refund does. verify_jwt = false: Google holds no Supabase
// JWT; the push's own Google-signed token is the gate
// (_shared/store/store-verify.ts). Behind the store_purchases flag: off, a
// notice answers 404 not_available and Pub/Sub delivers it again later;
// without the store keys it answers 503 not_configured.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readTextCapped, serveJson } from "../_shared/core/http.ts";
import { adminClient, readEFEnv } from "../_shared/core/auth.ts";
import { storeDeps } from "../_shared/store/store-deps.ts";
import { MAX_STORE_BODY_BYTES, receiveStoreNotice } from "../_shared/store/store-purchase.ts";

serveJson("webhook-google-play-event", async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);

  const envRes = readEFEnv();
  if (!envRes.ok) return envRes.response;

  const raw = await readTextCapped(req, MAX_STORE_BODY_BYTES);
  if (raw === null) return json({ ok: false, code: "body_too_large", error: "Body over 64 KB" }, 413);

  const answer = await receiveStoreNotice(storeDeps(adminClient(envRes.env)), "google", raw);
  return json(answer.body, answer.status);
});
