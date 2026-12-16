// Supabase Edge Function — internal-reservation-call-place (internal)
//
// THE Reservationist call engine — the sandbox AND the admin Playground are
// retired (2026-07-27): every ticket is a real public.reservations row and
// testing happens through the consumer app with config testCall mode ON (the
// place leg dials the test line instead of a real place). Invoked with
// { reservation_id, intent?: "book" (default) | "callback_retry" |
// "cancel_notice" | "reminder" } (no reservation_id or another intent: 400) by:
//   · consumer-reservation-create  (guest tapped Reserve)
//   · agent-confirmer-reservation-confirm    (negotiation re-fire: the guest picked
//     an alternative or proposed a new datetime → fresh Booker call)
//
// ACK-EARLY: validates + marks attempts_state='running', then the leg runs in
// an EdgeRuntime background task and the response returns immediately — the
// creator EFs never block on a phone call.
//
// CALLS END BY MESSAGE (MESITA-3618): a run PLACES one call, saves its
// conversation_id on the ticket and returns. It never watches the call. How
// the call ended arrives from webhook-elevenlabs-post-call (or the retry cron's
// read of a call still owed, once per sweep) and
// _shared/reservations/reservation-call-outcome.ts applies it — so a crash mid-call can
// neither lose a yes nor redial the place.
//
//   Leg 1 · consumer → business  up to retry.maxAttempts call intents, on the
//     retry protocol's clock (_shared/reservations/reservation-retry.ts) — the
//     agent calls the place ON BEHALF OF the guest; no answer → next intent.
//     Once answered, the verdict: what a1 RECORDED via agent-booker-outcome-report
//     (confirmed / counter_offer + alternatives / declined) outranks the
//     post-call analysis heuristic (call_successful=success → CONFIRMED).
//   Leg 2 · business → consumer  after a confirmation (call_context
//     "confirmation") OR a counter-offer (call_context "counter_offer", the
//     alternatives ride venue_alternatives) the outcome door parks the guest
//     call due now and kicks this engine with intent callback_retry (leg 3's
//     launcher). Skipped when the ticket has no guest number. On a
//     counter-offer the ticket STAYS pending — the guest's pick lands through
//     agent-confirmer-reservation-confirm, which re-fires this engine (≤2 rounds).
//
// RETRIES FOLLOW THE RETRY PROTOCOL (_shared/reservations/reservation-retry.ts):
// a no-answer parks the ticket with attempts_state='scheduled' +
// next_attempt_at — try 2 five minutes on, open or closed; try 3 on 30 min
// after the place next opens (30 min from now if it is open); later tries
// every 30 min while it is open — until retry.maxAttempts, and
// cron-reservations-retry wakes it. A run therefore places ONE call
// and returns; the run that resumes reads call_attempts and continues the
// sequence. See _shared/reservations/reservation-retry.ts.
//
// Number resolution, per side:
//   business — reservations.place_phone when pre-resolved (test tickets),
//     else config testCall (test mode defaults ON → never rings a real place
//     by accident), else the Reservations phone (place_settings.reservation_target),
//     else Google's places.phone (MESITA-3622, _shared/reservations/place-reservable.ts).
//   consumer — reservations.consumer_phone when pre-resolved, else the
//     consumer's own phone; empty → leg 2 is skipped.
//
// And per LINE: leg 1 dials FROM the place-facing line, leg 2 FROM the
// guest-facing one, so each side saves a different caller ID and a callback
// reaches the one inbound agent (a3), which serves a place calling from its
// saved number and sends a guest to the app. An unresolvable consumer line degrades to the business
// line rather than dropping a reservation that may already be confirmed.
//
// State transitions (reservation_state enum): pending → confirmed |
// declined | unreachable | unresolved. Every booking dead end — no number,
// outage clock spent, missing key, crash — ENDS the ticket (unresolved) and
// tells the guest (_shared/reservations/reservation-dead-end.ts, MESITA-3619). Every
// verdict the guest must hear about — those four, plus a counter-offer —
// also writes a Me › Notifications row (_shared/reservations/reservation-notification.ts).
//
// Auth: verify_jwt = true + requireInternalRequest — internal callers only.
//
// Layout: this file authenticates and validates the body;
// _shared/reservations/call-launch.ts gates and resolves numbers (the pure
// gates in call-launch-gates.ts); call-launch-intents.ts claims the ticket (one
// launch<Intent> per errand); _shared/reservations/call-legs.ts and
// call-leg-*.ts hold the background leg runners (MESITA-5448).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { launchReservationCall } from "../_shared/reservations/call-launch.ts";
import type { Intent } from "../_shared/reservations/call-launch-intents.ts";

// intent: see Intent in call-launch-intents.ts.
type Body = { reservation_id?: string; intent?: string };

serveJson("internal-reservation-call-place", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<Body>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const reservationId = bodyRes.body.reservation_id;
  if (!reservationId || typeof reservationId !== "string") {
    return json({ ok: false, error: "reservation_id required" }, 400);
  }
  // A missing intent is a booking call; any other value outside the closed
  // set is refused, never dialed as a booking (MESITA-6162).
  const rawIntent = bodyRes.body.intent;
  const intent: Intent | null = rawIntent === undefined || rawIntent === null || rawIntent === "book"
    ? "book"
    : rawIntent === "callback_retry" || rawIntent === "cancel_notice" || rawIntent === "reminder"
    ? rawIntent
    : null;
  if (!intent) return json({ ok: false, error: "intent must be book, callback_retry, cancel_notice or reminder" }, 400);

  return launchReservationCall(admin, reservationId, intent);
});
