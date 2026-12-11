// Supabase Edge Function — cron-reservations-retry (internal)
//
// THE waker for every parked reservation leg (docs/voice-agent/reservation-calls.md). The
// call engine can't sleep (the edge runtime dies at ~400s), so anything that
// must happen later is PARKED on the row and this poller — pg_cron, every
// minute — hands the due ones back to the engine.
//
// SWEEP ORDER IS LOAD-BEARING (eng-review 2026-08-04): dead work is buried
// BEFORE live work is woken, so a recovery after a cron outage can never dial
// a place about a slot that already passed.
//
//   0 · offers     a counter-offer nobody picked by its deadline (30 min
//                  before the latest offered slot, capped by the expiry) →
//                  the place is RELEASED (a place notice, swept in step 4
//                  this same run) and the ticket ends 'unresolved' with one
//                  guest notification (_shared/reservations/reservation-negotiation.ts,
//                  MESITA-3630). Before expiry, so an offer is never buried
//                  without telling the place.
//   0b · changes   a change the place asked for (MESITA-4073) that the
//                  guest never answered by change_expires_at → 'expired':
//                  the original table stands and a1 tells the place (a
//                  change_declined notice, woken in step 4 this same run).
//   1 · expiry     pending 4 h past reserved_at → 'unresolved' (no call),
//                  and the guest is told (Me › Notifications, MESITA-3619).
//                  `passed` stays DERIVED in the app; confirmed rows are
//                  never touched.
//   2 · moot       owed notices whose slot is 4 h gone → 'skipped' — a
//                  release call about last night's table helps nobody.
//   3 · reaper     claims stuck > 10 min whose call was NEVER PLACED are
//                  ZOMBIES (isolate died while dialing — deploy, wall kill):
//                  back to 'scheduled', due now, attempts and reported_verdict
//                  intact; the engine re-claims and resumes. A leg in flight
//                  with no claim time at all is taken at once (MESITA-5564).
//   3b · owed      a call that WAS placed (a conversation id is on the
//                  ticket) is never redialed: from the first sweep after
//                  it was placed (MESITA-5564) the conversation is read
//                  ONCE per sweep and applied through the same door as
//                  webhook-elevenlabs-post-call
//                  (_shared/reservations/reservation-call-outcome.ts). Still live after
//                  30 min → given up (a1: its reported verdict, else the
//                  call counts as an unanswered attempt and the next one is
//                  scheduled, MESITA-5561). Works with no webhook secret
//                  set; the webhook only makes it faster (MESITA-3618).
//   3c · claims    claimed_at is the clock of a call being dialed or on
//                  the line; a ticket that still carries one with no such
//                  call loses it (MESITA-5564).
//   4 · wakes      due bookings (reserved_at-bounded) → intent book · due
//                  callbacks → callback_retry · owed notices → cancel_notice
//                  · due reminders (config-gated) → reminder
//                  ('pending' rides regardless of clock — that state means a
//                  cancel EF's fire-and-forget invoke was lost).
//
// Safe to run hot: the engine claims each errand compare-and-swap style
// (rotating run_id), so an overlapping poll loses the swap and skips.
//
// Body: { limit?: number } — per-sweep batch cap (default 25).
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).
//
// Deploy: supabase functions deploy cron-reservations-retry

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, readLimit, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { sweepReservations } from "../_shared/reservations/retry-sweep.ts";

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

serveJson("cron-reservations-retry", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin } = ctx;

  const body = await readJsonOr<{ limit?: number }>(req, {});
  const limit = readLimit(body.limit, DEFAULT_LIMIT, MAX_LIMIT);

  return sweepReservations(admin, env, limit);
});
