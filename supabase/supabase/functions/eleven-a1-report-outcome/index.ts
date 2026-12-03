// Supabase Edge Function — eleven-a1-report-outcome (vendor caller)
//
// Caller = eleven-a1: the c2b OUTBOUND Booker — the agent leg that calls the
// place on the guest's behalf. Mid-call it reports what the place actually
// said, replacing inference from ElevenLabs' coarse call_successful flag:
//
//   { reference_code,
//     verdict: "confirmed" | "counter_offer" | "declined"
//            | "unreachable"   // never reached anyone who can book: voicemail,
//                              // IVR dead-end, "call back later"  → RETRYABLE
//            | "wrong_number", // the line is not this place           → TERMINAL
//     alternatives?: string[],   // speakable options: "afuera a las 10"
//     note?: string,
//     confirmed_time?: "HH:mm",  // MESITA-3957: confirmed at another time
//                                // inside the guest's window
//     terms?: string }           // a table time limit or tolerance a1 accepted
//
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
// and counter_offer mean the place answered (channel works), unreachable is
// documented and implemented as retryable (voicemail, IVR, "call back later").
// Firing on those would burn the cooldown window on a channel that isn't
// actually broken. The trigger buys only the Google refetch, which runs past
// the response (_shared/enrich/google-refetch.ts, MESITA-2420): the agent is mid-call
// and does not wait on Google. Best-effort: a refetch failure never fails the
// caller's outcome report.
//
// Deploy: supabase functions deploy eleven-a1-report-outcome

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAgentRequest } from "../_shared/core/request.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { cleanNote, placeNames, staleRunReply, ticketByCode } from "../_shared/reservations/agent-tools.ts";
import { normalizeAlternatives } from "../_shared/reservations/reservation-alternatives.ts";
import { writeReservation } from "../_shared/reservations/reservation-doc.ts";
import { loadEnrichmentTriggers, subprocessesFor } from "../_shared/enrich/enrich-triggers.ts";
import { refetchGoogleAfterWrongNumber } from "../_shared/enrich/google-refetch.ts";
import { runInBackground } from "../_shared/core/background.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { judgeReportedTime } from "../_shared/reservations/reservation-legs.ts";
import { DEFAULT_ZONE } from "../_shared/core/local-time.ts";

const VERDICTS = [
  "confirmed",
  "counter_offer",
  "declined",
  "unreachable",
  "wrong_number",
] as const;

serveJson("eleven-a1-report-outcome", async (req) => {
  const ctx = await requireAgentRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{
    reference_code?: unknown;
    verdict?: unknown;
    alternatives?: unknown;
    note?: unknown;
    run_id?: unknown;
    confirmed_time?: unknown;
    terms?: unknown;
    call_context?: unknown;
  }>(req, {});

  const verdict = typeof body.verdict === "string" ? body.verdict.trim() : "";
  if (!(VERDICTS as readonly string[]).includes(verdict)) {
    return json({
      ok: false,
      error: `verdict must be one of ${VERDICTS.join(" | ")}`,
    }, 400);
  }
  const ticket = await ticketByCode(admin, body.reference_code);
  if (!ticket) return json({ ok: false, error: "reservation not found for that reference_code" }, 404);
  // A notice call (cancellation, offer release, "the table stands") must not
  // overwrite confirmed_terms or refetch Google (MESITA-4146). Booking and
  // modification are the only calls that report an outcome.
  const callContext = typeof body.call_context === "string" ? body.call_context.trim() : "";
  const bookingReport = callContext === "booking" || callContext === "modification";
  const noticeLeg = ticket.notice_state === "running" && ticket.attempts_state !== "running";
  if ((callContext && !bookingReport) || (!callContext && noticeLeg)) {
    return json({ ok: true, ignored: true, reason: "not_a_booking" });
  }
  // Stale-run guard: a call from an orphaned run writes nothing. But when the
  // place just said yes or offered times, it is now holding something for a
  // guest who cancelled or rescheduled while a1 was on the phone (MESITA-3962):
  // a1 is still talking to the place, so it tells them on this same call.
  const stale = staleRunReply(body, ticket);
  if (stale) {
    if (verdict !== "confirmed" && verdict !== "counter_offer") return stale;
    return json({
      ok: true,
      stale_run: true,
      ignored: true,
      release_now: true,
      say: ticket.state === "cancelled"
        ? "El comensal acaba de cancelar desde la app. Dígale al restaurante, con una disculpa, que ya no aparte la mesa ni las opciones."
        : "El comensal acaba de cambiar su solicitud desde la app. Dígale al restaurante, con una disculpa, que no aparte esta mesa ni las opciones; Mesita vuelve a llamar con los nuevos datos.",
    });
  }

  // Structured {time,date?,note?} entries — see _shared/reservation-alternatives.ts.
  // Storing prose made every guest pick look like a brand-new proposal and cost
  // the place a second call. normalizeAlternatives still accepts the old string
  // form, so an agent build that hasn't picked up the new schema keeps working.
  const alternatives = normalizeAlternatives(body.alternatives).slice(0, 5);

  // MESITA-3957: a time other than the asked one is a1's to take only inside
  // the guest's window.
  let reportedTime: string | null = null;
  const confirmedTime = typeof body.confirmed_time === "string" ? body.confirmed_time.trim() : "";
  if (verdict === "confirmed" && confirmedTime) {
    const zone = (await placeNames(admin, [ticket.place_id])).get(ticket.place_id)?.zone ?? DEFAULT_ZONE;
    const judged = judgeReportedTime(
      ticket.reserved_at,
      ticket.time_window_minutes,
      confirmedTime,
      zone,
    );
    if (judged.kind === "outside") {
      return json({
        ok: false,
        error: "outside_window",
        say:
          "Esa hora queda fuera de lo que el comensal aceptó. No la confirmes: regístrala como counter_offer con esa opción; el comensal decide.",
      }, 422);
    }
    if (judged.kind === "invalid") {
      return json({ ok: false, error: "confirmed_time must be HH:mm (24 h)" }, 400);
    }
    if (judged.kind === "inside") reportedTime = judged.iso;
  }
  const terms = verdict === "confirmed" ? cleanNote(body.terms).slice(0, 300) : "";

  const write = await writeReservation(admin, {
    mode: "update",
    id: ticket.id,
    patch: {
      reported_verdict: verdict as
        | "confirmed"
        | "counter_offer"
        | "declined"
        | "unreachable"
        | "wrong_number",
      alternatives,
      outcome_note: cleanNote(body.note) || null,
      reported_time: reportedTime,
      confirmed_terms: terms || null,
    },
  });
  if (!write.ok) return json({ ok: false, error: write.error }, 500);

  if (verdict === "wrong_number") {
    runInBackground(emitOnReservationFailed(admin, ticket.project_id));
  }

  return json({
    ok: true,
    recorded: { reference_code: ticket.reference_code, verdict, alternatives, confirmed_time: reportedTime ? confirmedTime : null },
  });
});

// Best-effort — never lets an enrichment-side failure fail the outcome report
// the vendor agent is waiting on mid-call.
async function emitOnReservationFailed(
  admin: SupabaseClient,
  projectId: string,
): Promise<void> {
  try {
    const triggers = await loadEnrichmentTriggers(admin);
    const subprocesses = subprocessesFor(triggers, "on_reservation_failed");
    if (subprocesses.length === 0) return; // trigger disabled in the matrix

    const result = await refetchGoogleAfterWrongNumber(admin, projectId, {
      seededBy: "eleven-a1-report-outcome",
      subprocesses,
      cooldownHours: triggers.on_reservation_failed.cooldownHours,
    });
    if (!result.ran && result.reason === "error") {
      console.error(`[eleven-a1-report-outcome] Google refetch: ${result.error ?? "failed"}`);
    }
  } catch (err) {
    // Enrichment is a side effect of reporting a wrong number, never a
    // condition of it — log and let the outcome write stand.
    console.error(
      `[eleven-a1-report-outcome] Google refetch: ${errorMessage(err)}`,
    );
  }
}
