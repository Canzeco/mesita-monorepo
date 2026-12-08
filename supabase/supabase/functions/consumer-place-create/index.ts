// Supabase Edge Function — consumer-place-create (LIVE consumer create path)
//
// The signed-in consumer opens a Google-only result's full profile and
// passes its `googlePlaceId`. This is GET-OR-CREATE (MESITA-2298): a
// google_place_id Mesita already holds answers 200 with that row and
// `created: false`, before any limit and before any Google spend; a new one
// runs the shared core and answers 201 with `created: true`:
//   1. authenticate the consumer; an anonymous session is refused 401
//      `sign_in` before anything (MESITA-4681: anonymous visitors never add
//      a place),
//   2. look the id up; an existing row opens at once,
//   2b. Configurations › Creation › "Create the profile on open · consumer
//       app" must be on, else 403 `create_on_open_off` (no slot taken, no Google),
//   2c. the guest's month (MESITA-4681): at most Creation's places per
//       month, else 429 `monthly_limit`; after Google's Details the minimum
//       Google reviews and the Atlas category are checked by the same
//       verdict the Generate preview shows (_shared/places/consumer-create-verdict.ts),
//   2b'. MESITA-5180: while Creation charges (`enrichConsumerCreatePaid`), a
//       NEW place answers 402 `payment_required` with the price; the paid
//       create runs only from a paid place_creation_payments row
//       (_shared/places/place-create-payment.ts). The monthly cap counts
//       free creates only: paid adds never write its ledger.
//   2d. the account's daily add limit (places_added_per_account_day, only this
//       door takes it: the paid and Business adds take none), else 429
//       `create_quota_exceeded` (_shared/places/create-quota.ts); a place
//       the verdict below refuses (422) gives its slot back (MESITA-5896),
//   3. createMinimalPlace (_shared/places/create-place.ts): dedupe → Google spine →
//      save ready + enriched_at null. Does NOT seed Enricher. Guests vote
//      on the Enrich tab; the Crenup threshold queues Enricher 1–8.
//   A create that loses the unique-index race answers like step 2.
// Nothing here runs on a render, a prefetch or a pin tap: the client calls
// it only from the explicit open. Every open, whatever its outcome, leaves
// one place_open_events row (MESITA-2323), written after the outcome and
// never blocking the answer.
//
// Local:  supabase functions serve consumer-place-create
// Deploy: supabase functions deploy consumer-place-create

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { handleCreatePlace, openLog } from "../_shared/places/create-place-handler.ts";
import { consumerCreateGate, consumerCreateReply, consumerVerdictRefused } from "../_shared/places/create-place-gates.ts";
import { parseGooglePlaceId } from "../_shared/places/place-id.ts";

type Body = { googlePlaceId?: string };

serveJson("consumer-place-create", async (req) => {
  // Authenticate the consumer.
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  // Anonymous visitors never add a place (MESITA-4681), not even one Mesita holds:
  // the app sends them to sign in.
  if (user.raw?.is_anonymous === true) {
    return json({ ok: false, code: "sign_in", error: "Sign in to add places to Mesita." }, 401);
  }

  // Parse input.
  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const googlePlaceId = parseGooglePlaceId(bodyRes.body.googlePlaceId);
  if (!googlePlaceId) {
    return json({ ok: false, error: "googlePlaceId is required" }, 400);
  }

  const log = openLog(admin, googlePlaceId, user.id, "consumer-place-create");
  return await handleCreatePlace({ admin }, { googlePlaceId }, {
    callerName: "consumer-place-create",
    lookup: "background",
    log,
    gate: () => consumerCreateGate(admin, user.id, log, googlePlaceId),
    minGoogleReviews: (s) => s.minGoogleReviews,
    onVerdictRefused: consumerVerdictRefused(admin, user.id),
    reply: consumerCreateReply,
  });
});
