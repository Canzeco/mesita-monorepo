// a1's mid-call report of what the place said (agent-booker-outcome-report,
// MESITA-5448): the ticket write and the wrong-number Google refetch.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { cleanNote, placeNames, staleRunReply, ticketByCode } from "./agent-tools.ts";
import { normalizeAlternatives, offerIsBookable } from "./reservation-alternatives.ts";
import { type ReportedVerdict, type ReservationWriteResult, writeReservation } from "./reservation-doc.ts";
import { loadEnrichmentTriggers, subprocessesFor } from "../enrich/enrich-triggers.ts";
import { refetchGoogleAfterWrongNumber } from "../enrich/google-refetch.ts";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { judgeReportedTime } from "./reservation-legs.ts";
import { DEFAULT_ZONE } from "../core/local-time.ts";
import { inNightBan } from "./reservation-hours.ts";

export const VERDICTS = [
  "confirmed",
  "counter_offer",
  "declined",
  "unreachable",
  "wrong_number",
  // A phone menu or recording answered and no person came on (MESITA-5859):
  // the engine counts the call as no answer.
  "machine",
] as const;

/** A guarded write whose guards no longer held: with `select`, writeReservation
 *  answers ok:false code PGRST116 rather than a null row. */
function lostRace(write: ReservationWriteResult): boolean {
  return (!write.ok && write.code === "PGRST116") || (write.ok && !write.row);
}

export type ReportBody = {
  reference_code?: unknown;
  verdict?: unknown;
  alternatives?: unknown;
  note?: unknown;
  run_id?: unknown;
  confirmed_time?: unknown;
  terms?: unknown;
  call_context?: unknown;
};

/** Records a1's verdict on the ticket; `verdict` is already one of VERDICTS. */
export async function reportPlaceOutcome(
  admin: SupabaseClient,
  body: ReportBody,
  verdict: string,
): Promise<Response> {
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
  const heard = normalizeAlternatives(body.alternatives);
  // The place's clock judges its offers and a1's confirmed time.
  const zone = heard.some((a) => a.time) || (verdict === "confirmed" && body.confirmed_time)
    ? (await placeNames(admin, [ticket.place_id])).get(ticket.place_id)?.zone ?? DEFAULT_ZONE
    : DEFAULT_ZONE;
  // An offer the guest could never book (gone by, or in the 00:00-06:00 ban)
  // is never stored, so it is never shown or confirmed (MESITA-6605).
  const alternatives = heard.filter((a) => offerIsBookable(a, ticket.reserved_at, zone)).slice(0, 5);

  // MESITA-3957: a time other than the asked one is a1's to take only inside
  // the guest's window.
  // A counter-offer the guest cannot be offered anything from is not a
  // report: a1 asks the place again for times it can read out.
  if (verdict === "counter_offer" && !alternatives.some((a) => a.time)) {
    if (heard.some((a) => a.time)) {
      return json({
        ok: false,
        error: "counter_offer alternatives are all unbookable",
        say:
          "Mesita no reserva entre las 12 de la noche y las 6 de la mañana, ni horas que ya pasaron. Pregúntele al restaurante si puede a otra hora, y vuelva a registrar el resultado con esas opciones.",
      }, 422);
    }
    return json({
      ok: false,
      error: "counter_offer needs at least one alternative with a time",
      say:
        "No registré ninguna opción con hora. Pregúntele al restaurante a qué hora sí puede, y vuelva a registrar el resultado con esas opciones (hora en formato HH:mm).",
    }, 422);
  }

  let reportedTime: string | null = null;
  const confirmedTime = typeof body.confirmed_time === "string" ? body.confirmed_time.trim() : "";
  if (verdict === "confirmed" && confirmedTime) {
    const judged = judgeReportedTime(
      ticket.reserved_at,
      ticket.time_window_minutes,
      confirmedTime,
      zone,
    );
    // A time a1 takes alone must still be bookable: after now and not in
    // the 00:00-06:00 ban. Otherwise it is the guest's to decide, like any
    // time outside the window.
    const inside = judged.kind === "inside" ? new Date(judged.iso) : null;
    const unbookable = !!inside && (inside.getTime() <= Date.now() || inNightBan(zone, inside));
    if (judged.kind === "outside" || unbookable) {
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
      reported_verdict: verdict as ReportedVerdict,
      alternatives,
      outcome_note: cleanNote(body.note) || null,
      reported_time: reportedTime,
      confirmed_terms: terms || null,
    },
    // Compare-and-swap on the run read above: a guest who cancelled or
    // rescheduled mid-call rotates run_id, and this report then writes nothing.
    ...(ticket.run_id ? { match: { run_id: ticket.run_id }, select: "id" } : {}),
  });
  if (lostRace(write)) {
    return stale ?? json({
      ok: true,
      stale_run: true,
      ignored: true,
      release_now: true,
      say:
        "El comensal acaba de cambiar su solicitud desde la app. Dígale al restaurante, con una disculpa, que no aparte esta mesa ni las opciones; Mesita vuelve a llamar con los nuevos datos.",
    });
  }
  if (!write.ok) return json({ ok: false, error: write.error }, 500);

  if (verdict === "wrong_number") {
    runInBackground(emitOnReservationFailed(admin, ticket.project_id));
  }

  return json({
    ok: true,
    recorded: { reference_code: ticket.reference_code, verdict, alternatives, confirmed_time: reportedTime ? confirmedTime : null },
  });
}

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
      seededBy: "agent-booker-outcome-report",
      subprocesses,
      cooldownHours: triggers.on_reservation_failed.cooldownHours,
    });
    if (!result.ran && result.reason === "error") {
      console.error(`[agent-booker-outcome-report] Google refetch: ${result.error ?? "failed"}`);
    }
  } catch (err) {
    // Enrichment is a side effect of reporting a wrong number, never a
    // condition of it — log and let the outcome write stand.
    console.error(
      `[agent-booker-outcome-report] Google refetch: ${errorMessage(err)}`,
    );
  }
}
