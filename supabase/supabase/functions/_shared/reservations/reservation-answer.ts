// The guest answers the place in the app: consumer-reservation-confirm's
// accept, alternative pick and change accept/decline (MESITA-5448).

import { json } from "../core/http.ts";
import type { OpenRequest } from "../core/request.ts";
import {
  matchesOffer,
  normalizeAlternatives,
} from "./reservation-alternatives.ts";
import { fireCancelNotice, placeLocalDate } from "./agent-tools.ts";
import { readTicket, writeReservation } from "./reservation-doc.ts";
import {
  offerTakenNoticePatch,
  onTheSpotConfirmPatch,
  placeZoneOf,
  resolveRequestedSlot,
} from "./reservation-confirm.ts";
import { acceptChangePatch, changeIsOpen, keepOriginalPatch } from "./reservation-change.ts";
import { inNightBan, PLACE_CLOSED_CODE } from "./reservation-hours.ts";

export type AnswerBody = {
  reservation_id?: string;
  new_date?: string;
  new_time?: string;
  change?: string;
};

/** The owned ticket's columns an answer reads. */
export type AnswerTicket = {
  id: string;
  state: string;
  reserved_at: string;
  alternatives: unknown;
  consumer_confirmed_at: string | null;
  consumer_id: string;
  is_test: boolean;
  place_id: string;
  consumer_notify: string | null;
  party_size: number;
  notice_state: string | null;
  change_state: string | null;
  change_reserved_at: string | null;
  change_party_size: number | null;
  change_expires_at: string | null;
};

export const ANSWER_COLUMNS =
  "id, state, reserved_at, alternatives, consumer_confirmed_at, consumer_id, is_test, place_id, consumer_notify, party_size, notice_state, change_state, change_reserved_at, change_party_size, change_expires_at";

/** A repeat pick of the time already confirmed (MESITA-5944). The guest app
 *  (mobile features/reservations/api.ts) reads this code as done:
 *  change them together. */
export const ALREADY_CONFIRMED_CODE = "already_confirmed";
/** The offers were released before the pick landed. */
export const OFFERS_GONE_CODE = "offers_gone";

function sameInstant(a: string, b: Date): boolean {
  return Date.parse(a) === b.getTime();
}

function alreadyConfirmed(): Response {
  return json({
    ok: false,
    code: ALREADY_CONFIRMED_CODE,
    error: "this time is already confirmed",
  }, 409);
}

/** Applies the guest's answer to their own ticket. */
export async function answerReservation(
  ctx: OpenRequest,
  consumerId: string,
  body: AnswerBody,
  ticket: AnswerTicket,
): Promise<Response> {
  const { admin, env } = ctx;
  if (ticket.state === "cancelled") {
    return json({ ok: false, error: "this reservation is cancelled" }, 409);
  }

  // The guest answers the place's own change (MESITA-4073).
  if (body.change !== undefined) {
    if (body.change !== "accept" && body.change !== "decline") {
      return json({ ok: false, error: 'change must be "accept" or "decline"' }, 400);
    }
    const now = new Date();
    if (!changeIsOpen(ticket, now)) {
      return json({ ok: false, code: "change_not_open", error: "There is no change waiting for your answer." }, 409);
    }
    const accept = body.change === "accept";
    const notify: "call" | "app" = ticket.consumer_notify === "app" ? "app" : "call";
    const patch = accept
      ? acceptChangePatch(ticket, await placeZoneOf(admin, ticket.place_id), notify, now)
      : keepOriginalPatch("declined", ticket.notice_state, now);
    // Compare-and-swap on the open proposal: a double tap, or the cron
    // expiring it meanwhile, finds no row and answers 409.
    const write = await writeReservation(admin, {
      mode: "update",
      id: ticket.id,
      match: { consumer_id: consumerId, state: "confirmed", change_state: "proposed" },
      patch,
      select: "id",
    });
    if (!write.ok) {
      if (write.code === "PGRST116") {
        return json({ ok: false, code: "change_not_open", error: "There is no change waiting for your answer." }, 409);
      }
      return json({ ok: false, error: write.error }, 500);
    }
    // A decline owes the place one call: the original table stands.
    if (!accept && patch.notice_kind === "change_declined") {
      await fireCancelNotice(env, "consumer-reservation-confirm", ticket.id);
    }
    return json({ ok: true, change: accept ? "accepted" : "declined", changed: accept });
  }

  const wantsChange = body.new_date !== undefined || body.new_time !== undefined;

  // Accept the current slot (place already confirmed, or ack app-only confirm).
  if (!wantsChange) {
    if (ticket.state !== "confirmed" && ticket.state !== "pending") {
      return json({ ok: false, error: "reservation is not open to confirm" }, 409);
    }
    const nowIso = new Date().toISOString();
    const write = await writeReservation(admin, {
      mode: "update",
      id: ticket.id,
      // Compare-and-swap on the state read above: a ticket the cron released
      // or the place moved meanwhile is not stamped or its callback skipped.
      match: { consumer_id: consumerId, state: ticket.state },
      patch: {
        consumer_confirmed_at: nowIso,
        callback_state: "skipped",
        callback_next_attempt_at: null,
        last_call_state: "guest confirmed in the app",
      },
      select: "id",
    });
    if (!write.ok && write.code === "PGRST116") {
      return json({ ok: false, error: "the reservation changed meanwhile, try again" }, 409);
    }
    if (!write.ok) return json({ ok: false, error: write.error }, 500);
    return json({
      ok: true,
      guest_confirmed: true,
      changed: false,
      both_confirmed: ticket.state === "confirmed",
    });
  }

  // Pick a place alternative — only when the ticket is still pending with offers.
  if (ticket.state !== "pending" && ticket.state !== "confirmed") {
    return json({
      ok: false,
      error: "alternatives can only be accepted on a pending counter-offer",
    }, 409);
  }

  // The place's offers are in its own clock (MESITA-3626).
  const zone = await placeZoneOf(admin, ticket.place_id);
  const { date, time, next } = resolveRequestedSlot(
    ticket.reserved_at,
    body.new_date,
    body.new_time,
    { trim: true },
    zone,
  );
  if (!next) {
    return json({
      ok: false,
      error: "new_date must be YYYY-MM-DD and new_time HH:mm (place-local)",
    }, 400);
  }

  // A second tap on the time the first tap already confirmed (MESITA-5944):
  // the table is there, so the app shows it confirmed, not an error.
  if (ticket.state === "confirmed") {
    if (sameInstant(ticket.reserved_at, next)) return alreadyConfirmed();
    return json({
      ok: false,
      error: "alternatives can only be accepted on a pending counter-offer",
    }, 409);
  }

  const offered = normalizeAlternatives(ticket.alternatives);
  if (!matchesOffer(offered, date, time, placeLocalDate(ticket.reserved_at, zone))) {
    return json({
      ok: false,
      error: "That time isn't one of the place's offers. Pick an alternative or reschedule.",
    }, 400);
  }

  // An offer whose time has gone by is no longer held.
  if (next.getTime() <= Date.now()) {
    return json({ ok: false, code: OFFERS_GONE_CODE, error: "esa hora ya pasó: that time has already passed" }, 409);
  }
  // Nothing is booked 00:00-06:00, even a time the place itself offered: an
  // offer stored before MESITA-6605 filtered them is refused here.
  if (inNightBan(zone, next)) {
    return json({
      ok: false,
      code: PLACE_CLOSED_CODE,
      error: "Mesita doesn't book tables between 00:00 and 06:00. Pick another time or reschedule.",
    }, 409);
  }

  const guestNotify: "call" | "app" = ticket.consumer_notify === "app" ? "app" : "call";

  // The place hears which time was taken (MESITA-5918): the notice rides the
  // confirm's own write, so a double tap (the second finds no pending row)
  // queues it once.
  const confirm = await writeReservation(admin, {
    mode: "update",
    id: ticket.id,
    match: { consumer_id: consumerId, state: "pending" },
    patch: {
      ...onTheSpotConfirmPatch({
        next,
        zone,
        notify: guestNotify,
        lastCallState:
          `guest took the place's own ${date} ${time} offer in the app — confirmed on the spot; a1 tells the place`,
      }),
      ...offerTakenNoticePatch(),
    },
    select: "id",
  });
  if (!confirm.ok) {
    // No pending row: a second tap, or the cron released the offer meanwhile.
    if (confirm.code === "PGRST116") {
      // Two taps in flight at once: the loser finds the winner's table.
      const now = await readTicket<{ state: string; reserved_at: string }>(admin, ticket.id, "state, reserved_at");
      if (now.row?.state === "confirmed" && sameInstant(now.row.reserved_at, next)) {
        return alreadyConfirmed();
      }
      return json({ ok: false, code: OFFERS_GONE_CODE, error: "the place's options are no longer held" }, 409);
    }
    return json({ ok: false, error: confirm.error }, 500);
  }
  await fireCancelNotice(env, "consumer-reservation-confirm", ticket.id);

  return json({
    ok: true,
    guest_confirmed: true,
    changed: true,
    confirmed_on_the_spot: true,
    both_confirmed: true,
  });
}
