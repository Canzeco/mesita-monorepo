// Supabase Edge Function — agent-booker-outcome-report (vendor caller)
//
// Caller = eleven-a1: the c2b OUTBOUND Booker — the agent leg that calls the
// place on the guest's behalf. Mid-call it reports what the place actually
// said, replacing inference from ElevenLabs' coarse call_successful flag:
//
//   { reference_code,
//     verdict: "confirmed" | "counter_offer" | "declined"
//            | "unreachable"   // a person answered but nobody who can book:
//                              // switchboard dead-end, "call back later" → RETRYABLE
//            | "machine"       // a phone menu, recording or voicemail answered
//                              // and no person came on (MESITA-5859): the
//                              // call counts as no answer           → RETRYABLE
//            | "wrong_number", // the line is not this place           → TERMINAL
//     alternatives?: string[],   // speakable options: "afuera a las 10"
//     note?: string,
//     confirmed_time?: "HH:mm",  // MESITA-3957: confirmed at another time
//                                // inside the guest's window
//     terms?: string,            // a table time limit or tolerance a1 accepted
//     run_id?: string,           // the run's id: an orphaned run writes nothing
//     call_context?: string }    // "booking" | "modification" report; any other
//                                // (a notice call) answers 200 ignored not_a_booking
//
// An unknown verdict answers 400, an unknown reference_code 404.
// A confirmed_time outside the guest's window answers 422: a1 must not take
// it alone, so it reports counter_offer instead and the guest decides.
//
// unreachable vs declined matters: declined is the place SAYING NO (terminal,
// real signal); unreachable is us never getting to ask (worth another attempt).
// wrong_number must never retry — redialling just rings a stranger again.
//
// Writes reported_verdict / alternatives / outcome_note onto the ticket. It
// deliberately does NOT flip state or fire the confirmation leg — the engine
// owns those transitions; the negotiation loop (follow-up) consumes what this
// records. Auth: anon-key bearer + x-agent-secret (see _shared/reservations/agent-tools.ts).
//
// on_reservation_failed emitter (MESITA-1189): a "wrong_number" verdict is the
// ONE terminal, unambiguous signal that the stored channel is stale — declined
// and counter_offer mean the place answered (channel works), unreachable and
// machine are retryable (a menu, a recording, "call back later").
// Firing on those would burn the cooldown window on a channel that isn't
// actually broken. The trigger buys only the Google refetch, which runs past
// the response (_shared/enrich/google-refetch.ts, MESITA-2420): the agent is mid-call
// and does not wait on Google. Best-effort: a refetch failure never fails the
// caller's outcome report.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import { type ReportBody, reportPlaceOutcome, VERDICTS } from "../_shared/reservations/place-call-report.ts";

serveJson("agent-booker-outcome-report", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const bodyRes = await readJson<ReportBody>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  const verdict = typeof body.verdict === "string" ? body.verdict.trim() : "";
  if (!(VERDICTS as readonly string[]).includes(verdict)) {
    return json({
      ok: false,
      error: `verdict must be one of ${VERDICTS.join(" | ")}`,
    }, 400);
  }
  return await reportPlaceOutcome(admin, body, verdict);
});
