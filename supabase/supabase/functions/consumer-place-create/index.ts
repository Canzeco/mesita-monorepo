// Supabase Edge Function — consumer-place-create (LIVE consumer create path)
//
// The signed-in consumer opens a Google-only result's full profile and
// passes its `googlePlaceId`. This is GET-OR-CREATE (MESITA-2298): a
// google_place_id Mesita already holds answers 200 with that row and
// `created: false`, before any limit and before any Google spend; a new one
// runs the shared core and answers 201 with `created: true`:
//   1. authenticate the consumer; an anonymous session is refused 401
//      `sign_in` by the door (requireConsumerRequest) before anything
//      (MESITA-4681: anonymous visitors never add a place),
//   1b. `googlePlaceId` must parse as a Google place id, else 400,
//   2. look the id up; an existing row opens at once (a paused or archived
//      one is 409 `place_not_listed`, MESITA-6182),
//   2b. Settings › Places › Creation › "Create the profile on open · consumer
//       app" must be on, else 403 `create_on_open_off` (no slot taken, no Google),
//   2c. no count of adds, by day or by month (MESITA-6309, MESITA-6315);
//       after Google's Details the minimum
//       Google reviews and the Categories category are checked by the same
//       verdict the Generate preview shows (_shared/places/consumer-create-verdict.ts),
//   2b'. MESITA-5180: while Creation charges (`enrichConsumerCreatePaid`), a
//       NEW place answers 402 `payment_required` with the price; the paid
//       create runs only from a paid place_creation_payments row
//       (_shared/places/place-create-payment.ts).
//   3. createMinimalPlace (_shared/places/create-place.ts): dedupe → Google spine →
//      save `building` with the quick door profile, then start the first
//      build on Render (MESITA-6926). Afterwards a signed-in guest's view
//      counts toward the next Enrich run (applyPlaceRequest, called for
//      consumer-activity-track's `viewed`).
//   A create that loses the unique-index race answers like step 2.
// Nothing here runs on a render, a prefetch or a pin tap: the client calls
// it only from the explicit open. Every open, whatever its outcome, leaves
// one place_open_events row (MESITA-2323), written after the outcome and
// never blocking the answer.
//
// MESITA-6390: a place this open CREATED writes place_added on the guest's
// add flow (`flow_id`, when it is theirs) or on a fresh one (add_started +
// place_added), past the answer. Opening a place Mesita holds writes nothing.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { handleCreatePlace, openLog } from "../_shared/places/create-place-handler.ts";
import { consumerCreateGate, consumerCreateReply } from "../_shared/places/create-place-gates.ts";
import { parseGooglePlaceId } from "../_shared/places/place-id.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { placeAdded } from "../_shared/places/add-funnel.ts";

type Body = { googlePlaceId?: string; flow_id?: unknown };

serveJson("consumer-place-create", async (req) => {
  // Authenticate the consumer. The door refuses an anonymous session (401
  // `sign_in`): anonymous visitors never add a place (MESITA-4681), not even
  // one Mesita holds, and the app sends them to sign in.
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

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
    gate: () => consumerCreateGate(admin, log),
    reply: (created) => {
      runInBackground(placeAdded(admin, { userId: user.id, door: "consumer", place: created.place, sentFlowId: bodyRes.body.flow_id }));
      return consumerCreateReply(created);
    },
  });
});
