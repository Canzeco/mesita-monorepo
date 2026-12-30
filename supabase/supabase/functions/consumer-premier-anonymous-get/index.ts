// Supabase Edge Function — consumer-premier-anonymous-get
//
// MESITA-6904: the guest web's Upgrade page for a place, with no sign-in —
// what the place has now, the year of Premier the server sells and at what
// price, and Checkout's return (consumer-premier-anonymous-start opens the
// Checkout).
//   { place_id }             → the read of consumer-premier-refill-get for a
//                              reader with no session: { ok, level, plans,
//                              signed_in: false, owner: "none" | "other",
//                              refill, packs, no_refund }.
//                              A claimed place's pack is for sale too
//                              (MESITA-6931).
//   { place_id, session_id } → Checkout's return (`?refill=`): that purchase,
//                              if it was bought with no sign-in, is settled
//                              with Stripe first; the answer adds
//                              purchase: { status, line, tier, ends_at } | null.
//                              The Checkout's id is the capability.
// 404 not_found: no such place. Never who owns it: no name or email leaves here.
//
// verify_jwt = true (the publishable key's JWT); no session is read.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readRefill } from "../_shared/premier/refill-read.ts";

serveJson("consumer-premier-anonymous-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const placeId = body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const sessionId = typeof body.session_id === "string" && body.session_id ? body.session_id : null;
  return await readRefill({ admin, user: null }, { placeId, sessionId, anonymousBuyer: true });
});
