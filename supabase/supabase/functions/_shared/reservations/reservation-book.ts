// The guest books a table: consumer-reservation-create's fields, gates,
// capped insert and hand-off to the Reservationist (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { signInPhone } from "../consumers/sign-in-code.ts";
import { tellGuestSoon } from "./reservation-doc.ts";
import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { generateReservationCode } from "./reservation-code.ts";
import { attachPlaces } from "./reservation-places.ts";
import {
  ALREADY_RESERVED_CODE,
  ALREADY_RESERVED_MESSAGE,
  bookedInTestMode,
  type CreateGuardStore,
  type CreateTicket,
  guardCreate,
  readRequestId,
} from "./reservation-create.ts";
import {
  DEFAULT_TIME_WINDOW,
  PASSED_GRACE_MS,
  SEATING_VALUES,
  TIME_WINDOW_VALUES,
} from "./reservation-doc.ts";
import { isBeyondBookingHorizon } from "./reservation-bounds.ts";
import { tellPlace } from "../business/place-live.ts";
import { DEFAULT_ZONE, zoneMonthStart } from "../core/local-time.ts";
import {
  PLACE_CLOSED_CODE,
  PLACE_CLOSED_MESSAGE,
  slotInHours,
} from "./reservation-hours.ts";
import { fromPlaceIdRow } from "../places/place-id.ts";
import { accountDeletedResponse, isDeletedConsumer } from "../consumers/delete-history-free.ts";
import { isPlaceProfileReady } from "../places/place-state.ts";
import {
  RESERVATIONS_OFF_CODE,
  RESERVATIONS_OFF_MESSAGE,
  readReservable,
} from "./place-reservable.ts";
import {
  monthlyReservationCap,
  RESERVATION_LIMIT_CODE,
  RESERVATION_LIMIT_MESSAGE,
} from "./reservation-cap.ts";
import { effectivePlan, needsRefresh, PLAN_COLUMNS, type PlanRow, syncPlan } from "../consumers/guest-plan.ts";
import { runInBackground } from "../core/background.ts";
import { notifyReservationOutcome } from "./reservation-notification.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";

export type CreateBody = {
  project_id?: string;
  reserved_at?: string;
  party_size?: number;
  notes?: string;
  /** The name the table is under (MESITA-3607). Older clients omit it and
   *  book under the profile's last name. */
  first_name?: string;
  last_name?: string;
  consumer_notify?: string;
  request_id?: string;
  /** MESITA-3957: 0 · 30 · 60; older clients omit it and get the default. */
  time_window_minutes?: number;
  /** MESITA-3957: any · inside · outside · bar. */
  seating?: string;
  confirm_notify?: string;
  /** MESITA-5295: the number to call the guest back on, typed on the You
   *  step. Absent (older clients) = the profile's; "" = no number, so no
   *  call to the guest. */
  consumer_phone?: string | null;
};

/** The Reserve form's fields, checked. */
export type CreateInput = {
  body: CreateBody;
  placeId: string;
  reservedAt: Date;
  reservedAtIso: string;
  partySize: number;
  callbackPhone: string | null | undefined;
  guestNotify: "app" | "call";
  confirmNotify: "app" | "call";
  timeWindow: number;
  seating: string;
  requestId: string | null;
};

const TICKET_COLUMNS =
  "id, reference_code, reserved_at, party_size, state:status, notes, consumer_notify, created_at, place_id, time_window_minutes, seating";

/** Checks the fields after project_id and reserved_at are known strings.
 *  A 400 Response when one is wrong. */
export function readCreateInput(body: CreateBody): CreateInput | Response {
  const reservedAt = new Date(body.reserved_at as string);
  if (Number.isNaN(reservedAt.getTime())) {
    return json({ ok: false, error: "reserved_at must be a valid ISO 8601 timestamp" }, 400);
  }
  // A past slot must never reach the Booker — it would phone a place to ask for
  // a table that has already come and gone. The clients block past slots in the
  // picker, but this is the real gate: consumer-reservation-update has
  // always rejected past instants and create silently did not.
  if (reservedAt.getTime() < Date.now()) {
    return json({ ok: false, error: "Pick a time in the future." }, 400);
  }
  // Keep in lock-step with consumer-reservation-update (MAX_PARTY=10)
  // and both consumer UIs — create must not accept sizes update rejects.
  const MAX_PARTY = 10; // MESITA-3613
  const partySize = Math.trunc(Number(body.party_size));
  if (!Number.isFinite(partySize) || partySize < 1 || partySize > MAX_PARTY) {
    return json({ ok: false, error: `party_size must be 1..${MAX_PARTY}` }, 400);
  }
  // MESITA-5295: a typed callback number must be a whole one; "" = none.
  const rawPhone = body.consumer_phone;
  const noPhone = rawPhone === null || (typeof rawPhone === "string" && rawPhone.trim() === "");
  const callbackPhone: string | null | undefined = rawPhone === undefined ? undefined : noPhone ? null : signInPhone(rawPhone);
  if (rawPhone !== undefined && !noPhone && !callbackPhone) {
    return json({ ok: false, code: "bad_phone", error: "Enter the whole number with its country code." }, 400);
  }
  // No number, no call to the guest: both answers come in the app.
  const guestNotify = callbackPhone === null ? "app" : body.consumer_notify === "app" ? "app" : "call";
  // How a confirmed table reaches the guest (MESITA-4187): app unless asked.
  const confirmNotify = callbackPhone !== null && body.confirm_notify === "call" ? "call" : "app";
  const timeWindow = body.time_window_minutes === undefined || body.time_window_minutes === null
    ? DEFAULT_TIME_WINDOW
    : body.time_window_minutes;
  if (!(TIME_WINDOW_VALUES as readonly unknown[]).includes(timeWindow)) {
    return json({ ok: false, error: `time_window_minutes must be one of ${TIME_WINDOW_VALUES.join(", ")}` }, 400);
  }
  const seating = body.seating === undefined || body.seating === null ? "any" : body.seating;
  if (!(SEATING_VALUES as readonly unknown[]).includes(seating)) {
    return json({ ok: false, error: `seating must be one of ${SEATING_VALUES.join(", ")}` }, 400);
  }
  const requestId = readRequestId(body.request_id);
  const reservedAtIso = reservedAt.toISOString();
  return {
    body,
    placeId: body.project_id as string,
    reservedAt,
    reservedAtIso,
    partySize,
    callbackPhone,
    guestNotify,
    confirmNotify,
    timeWindow,
    seating,
    requestId,
  };
}

/** Gates, the capped insert and the hand-off to the Reservationist. */
export async function createReservation(ctx: UserRequest, input: CreateInput): Promise<Response> {
  const { env, admin, user } = ctx;
  const consumerId = user.id;
  const {
    body,
    placeId,
    reservedAt,
    reservedAtIso,
    partySize,
    callbackPhone,
    guestNotify,
    confirmNotify,
    timeWindow,
    seating,
    requestId,
  } = input;

  // ── One tap, one reservation (MESITA-3619) ──────────────────────────────
  // Before every other gate: a replay must return its ticket even if the
  // cap has since filled.
  const guardStore: CreateGuardStore = {
    async byRequest(cid, rid) {
      const { data, error } = await admin
        .from("reservations")
        .select(TICKET_COLUMNS)
        .eq("consumer_id", cid)
        .eq("request_id", rid)
        .maybeSingle();
      if (error) throw new Error(`request lookup failed: ${error.message}`);
      return fromPlaceIdRow(data ?? null) as CreateTicket | null;
    },
    async liveHere(cid, pid, since) {
      const { data, error } = await admin
        .from("reservations")
        .select(TICKET_COLUMNS)
        .eq("consumer_id", cid)
        .eq("place_id", pid)
        .gte("reserved_at", since)
        .in("status", ["pending", "confirmed"])
        .limit(1)
        .maybeSingle();
      if (error) throw new Error(`duplicate lookup failed: ${error.message}`);
      return fromPlaceIdRow(data ?? null) as CreateTicket | null;
    },
  };
  let guard;
  try {
    guard = await guardCreate(guardStore, {
      consumerId,
      placeId,
      reservedAtIso,
      requestId,
    });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
  if (guard.kind === "replay") {
    const [withPlace] = await attachPlaces(admin, [guard.ticket as { project_id?: string | null }]);
    return json({ ok: true, reservation: withPlace ?? guard.ticket, call_triggered: false, replayed: true });
  }
  if (guard.kind === "duplicate") {
    return json({
      ok: false,
      code: ALREADY_RESERVED_CODE,
      error: ALREADY_RESERVED_MESSAGE,
      reservation_id: guard.ticket.id,
    }, 409);
  }

  // ── The place must still exist ──────────────────────────────────────────
  // Clients can hold a place id that has since been deleted — the swipe deck
  // persists its card list in sessionStorage, and an admin reset re-creates
  // places under FRESH uuids. Without this check the insert reaches Postgres
  // and the raw FK message ("violates foreign key constraint
  // reservations_place_id_fkey") is what the guest reads. Fail clean,
  // and give the client a code it can act on.
  //
  // The constraint was `reservations_project_id_fkey` when this was written;
  // the rename carried it too, so the old name is a message no guest can see
  // any more (MESITA-1718, verified against the live catalog).
  const { data: placeRow, error: placeErr } = await admin
    .from("places")
    .select("id, content_state:content_status")
    .eq("id", placeId)
    .maybeSingle();
  if (placeErr) return json({ ok: false, error: placeErr.message }, 500);
  if (!placeRow) {
    return json({
      ok: false,
      code: "place_not_found",
      error: "That place isn't available anymore. Refresh to get the latest list.",
    }, 404);
  }
  if (!isPlaceProfileReady((placeRow as { content_state?: unknown }).content_state)) {
    return json({
      ok: false,
      code: "profile_not_ready",
      error: "This place's profile hasn't been created yet.",
    }, 409);
  }

  // ── The place must take reservations (MESITA-2156, MESITA-3622) ────────
  // The switch on AND a number to call. Every client shows Reserve Off
  // otherwise, but a stale tab or a direct call would still make a ticket
  // nobody can ring.
  const reservable = await readReservable(admin, placeId);
  if (reservable.error) return json({ ok: false, error: reservable.error }, 500);
  if (!reservable.reservable) {
    return json({
      ok: false,
      code: RESERVATIONS_OFF_CODE,
      error: RESERVATIONS_OFF_MESSAGE,
    }, 409);
  }

  // ── The time must be inside the place's hours (MESITA-3953) ────────────
  // The form offers only those times; a stale tab or a direct call doesn't.
  if (slotInHours(reservable.hours, reservable.zone, reservedAt) === false) {
    return json({ ok: false, code: PLACE_CLOSED_CODE, error: PLACE_CLOSED_MESSAGE }, 409);
  }
  // One calendar month ahead, on the place's clock (MESITA-4139). The form
  // already stops there; a direct call must not book past it.
  if (isBeyondBookingHorizon(reservedAt, new Date(), reservable.zone || DEFAULT_ZONE)) {
    return json({ ok: false, error: "Pick a time within the next month." }, 400);
  }

  const { data: consumerRow, error: consumerErr } = await admin
    .from("consumers")
    .select(`deleted_at, ${PLAN_COLUMNS}`)
    .eq("id", consumerId)
    .maybeSingle();
  if (consumerErr) return json({ ok: false, error: consumerErr.message }, 500);
  if (isDeletedConsumer(consumerRow)) return accountDeletedResponse();

  // ── The booking name (MESITA-1806) ──────────────────────────────────────
  // THE gate for the last name. Onboarding stopped asking for it — it is four
  // fields in front of someone who hasn't seen a place yet — and the
  // reservation sheet asks instead, where the guest can see why. This is the
  // half that actually enforces it: the client's field is a courtesy, and a
  // client cached from before that shipped has no field at all.
  //
  // It is not cosmetic. internal-reservation-call-place books the table
  // under the full name (host systems key on "last name + party size"), and
  // when the place calls back, agent-reservation-get finds the booking
  // by fuzzy first/last match. A first-name-only booking is a table nobody can
  // find. Tickets deliberately did NOT gate this way — validate-web-get-ticket
  // fell back to the first name at the door (retired, MESITA-2090).
  const cleanName = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 60) : "");
  const firstName = cleanName(body.first_name);
  const lastName = cleanName(body.last_name);
  // Both names, always (MESITA-3629, Pato: "first and last names must be
  // mandatory"): the profile's last name no longer stands in for them.
  if (!firstName || !lastName) {
    return json({
      ok: false,
      code: "name_required",
      error: "Add the first and last name the table is under.",
    }, 400);
  }

  // ── Monthly reservation cap (_shared/reservations/reservation-cap.ts) ────────────────
  // Each reservation is a metered call. The cap is the guest's plan's, or the
  // one an operator set for them (MESITA-2555). It always applies: the admin
  // switch that lifted it is retired (MESITA-6329); test bookings stay out of
  // the count instead.
  const { data: settingsRow } = await admin
    .from("app_config")
    .select("reservations_config")
    .eq("id", 1)
    .maybeSingle();
  // MESITA-5921: test mode on now marks this booking a test, once and for
  // good. A test booking stays out of the cap's count, the calendar feed,
  // and wears Admin's Test chip.
  const isTest = bookedInTestMode(settingsRow?.reservations_config);

  // Pro is paid by subscription (MESITA-3870, _shared/consumers/guest-plan.ts): a
  // paid period that ran out is read back from Stripe once before the
  // plan's cap applies, so a renewal Stripe already charged never blocks.
  const livemode = boostLivemode();
  let planRow = consumerRow as PlanRow | null;
  const stripeKey = boostStripeKey();
  if (stripeKey && needsRefresh(planRow, Date.now(), livemode)) {
    try {
      planRow = await syncPlan(admin, stripeClient(stripeKey), consumerId, String(planRow!.plan_stripe_subscription), livemode);
    } catch (err) {
      console.error("[consumer-reservation-create] plan_sync_failed", JSON.stringify({ consumer_id: consumerId, error: String(err) }));
    }
  }
  const cap = monthlyReservationCap({
    plan: effectivePlan(planRow, Date.now(), livemode),
    reservation_cap_override: planRow?.reservation_cap_override,
  });
  // The guest's month is Mexico City's (MESITA-3626): the cap is the
  // guest's, not a place's.
  const monthStart = zoneMonthStart(new Date(), DEFAULT_ZONE);
  const liveSince = new Date(Date.now() - PASSED_GRACE_MS).toISOString();

  // ── Daily creates (MESITA-6606) ─────────────────────────────────────────
  // Every create rings a place on a paid call at once, and a cancelled
  // ticket gives its monthly slot back (MESITA-3958). One slot of
  // reservation_creates_per_guest_day is taken here, just before the
  // insert, and kept whatever the ticket does later.
  const daily = await takeDailyCreate(admin, consumerId, requestId);
  if (daily.refusal) return daily.refusal;

  // Count, live-ticket check and insert are one locked call (MESITA-4139).
  const inserted = await insertCapped(admin, {
    p_consumer_id: consumerId,
    p_place_id: placeId,
    p_reserved_at: reservedAtIso,
    p_party_size: partySize,
    p_notes: (body.notes ?? "").trim() || null,
    p_consumer_notify: guestNotify,
    p_confirm_notify: confirmNotify,
    p_guest_first_name: firstName,
    p_guest_last_name: lastName,
    p_request_id: requestId,
    p_time_window_minutes: timeWindow,
    p_seating: seating,
    p_month_start: monthStart.toISOString(),
    p_cap: cap,
    p_live_since: liveSince,
    p_is_test: isTest,
    p_consumer_phone: callbackPhone ?? null,
  });
  // No new ticket, no slot used: the daily take goes back. A ticket that was
  // made but could not be read back still exists and is still called, so it
  // keeps its slot (MESITA-6618).
  if (!madeTicket(inserted) && daily.took) await giveBackDailyCreate(admin, consumerId, requestId);
  if (inserted.kind === "replay") {
    const [withPlace] = await attachPlaces(admin, [inserted.row as { project_id?: string | null }]);
    return json({ ok: true, reservation: withPlace ?? inserted.row, call_triggered: false, replayed: true });
  }
  if (inserted.kind === "already_reserved") {
    return json({
      ok: false,
      code: ALREADY_RESERVED_CODE,
      error: ALREADY_RESERVED_MESSAGE,
      reservation_id: inserted.reservationId,
    }, 409);
  }
  if (inserted.kind === "limit") {
    return json({
      ok: false,
      code: RESERVATION_LIMIT_CODE,
      error: RESERVATION_LIMIT_MESSAGE,
      limit: inserted.limit ?? cap,
    }, 409);
  }
  if (inserted.kind === "error") {
    return json({ ok: false, error: inserted.error }, 500);
  }
  if (inserted.kind === "created_unread") {
    // The ticket exists, born scheduled and due now: hand it to the
    // Reservationist as any new ticket (the minute cron would push it anyway),
    // and answer with its id so a retry of the same request_id replays it.
    console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "created_unread", reservation_id: inserted.reservationId, error: inserted.error }));
    await tellPlace(admin, "reservation", inserted.reservationId, placeId);
    await invokeInternalCaller(env, "consumer-reservation-create", "internal-reservation-call-place", { reservation_id: inserted.reservationId });
    return json({ ok: false, error: "Your reservation was made but couldn't be shown. Check Bookings.", reservation_id: inserted.reservationId }, 500);
  }
  const reservation = inserted.row;

  // MESITA-5892: a fresh booking reaches the place's open Business Console.
  // reservation_insert_capped writes outside writeReservation, so the door's
  // nudge never runs here; a replay returned above and moved nothing.
  await tellPlace(admin, "reservation", reservation.id, placeId);

  // Same flat `place` shape the clients already speak.
  const [withPlace] = await attachPlaces(admin, [
    reservation as { project_id?: string | null },
  ]);

  // Me › Notifications says the table is being asked for, and the phone hears
  // it when the "Reservation made" switch is on (MESITA-5723). After the
  // answer: the row and the push never hold up or fail the booking.
  const place = (withPlace as { place?: { name?: string | null; photos?: unknown } | null } | undefined)?.place;
  runInBackground(notifyReservationOutcome(admin, {
    consumerId,
    reservationId: reservation.id,
    referenceCode: typeof reservation.reference_code === "string" ? reservation.reference_code : null,
    outcome: "made",
    placeName: place?.name ?? null,
    placePhotos: place?.photos ?? null,
  }));

  // Hand off to the Reservationist. It rings now, open or closed
  // (MESITA-5009, call-legs.ts).
  // Best-effort — the reservation already exists, so a call-trigger failure must
  // NOT fail the request: the ticket was born scheduled and due now, so the
  // minute cron pushes it again (MESITA-3619).
  const call = await invokeInternalCaller(
    env,
    "consumer-reservation-create",
    "internal-reservation-call-place",
    { reservation_id: reservation.id },
  );

  return json({
    ok: true,
    reservation: withPlace ?? reservation,
    call_triggered: call.ok,
  });
}

/** The daily create limit (MESITA-6606): app_limits' number, Pato's on
 *  Admin › Limits, rolling 24 hours, by the guest's id. */
export const DAILY_CREATE_LIMIT_KEY = "reservation_creates_per_guest_day" as const;

/** What a guest over the daily limit reads when a client prints `error`.
 *  The code is the monthly cap's (RESERVATION_LIMIT_CODE), which every
 *  guest app already treats as a cap refusal; `window: "day"` and
 *  `retry_at` tell the two apart. */
export const DAILY_CREATE_LIMIT_MESSAGE = "You've reached today's reservation limit. Try again later.";

/**
 * One slot of the guest's daily creates. `refusal` is the answer to send:
 * 409 `reservation_limit_reached` with `window: "day"` and `retry_at` (when
 * a slot frees; limit_take logs the hit in app_limit_hits), or 500 when the
 * take could not be asked: a door that places a paid call never goes past a
 * limit it could not read. `took` is true when this call recorded a new
 * take (not a repeat of the same request_id inside the window, and not a
 * limit that is off), so only that take is ever given back.
 */
export async function takeDailyCreate(
  admin: SupabaseClient,
  consumerId: string,
  requestId: string | null,
): Promise<{ refusal: Response | null; took: boolean }> {
  const take = await limitTake(admin, DAILY_CREATE_LIMIT_KEY, limitSubjectId(consumerId), requestId ?? undefined);
  if (take.status === "allowed") return { refusal: null, took: take.again !== true };
  if (take.status === "refused") {
    console.log("[consumer-reservation-create]", JSON.stringify({ outcome: "daily_limit", retry_at: take.retryAt }));
    return {
      refusal: json({
        ok: false,
        code: RESERVATION_LIMIT_CODE,
        window: "day",
        error: DAILY_CREATE_LIMIT_MESSAGE,
        retry_at: take.retryAt,
      }, 409),
      took: false,
    };
  }
  console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "limit_failed", error: take.error }));
  return { refusal: json({ ok: false, error: "Couldn't make the reservation. Try again." }, 500), took: false };
}

/** Gives the daily slot back when the insert made no ticket (a replay, a
 *  live ticket already here, the monthly cap, an error): by the request_id
 *  when there is one, else the guest's newest take. Never throws: a slot
 *  that could not be given back only errs toward fewer creates. */
export async function giveBackDailyCreate(admin: SupabaseClient, consumerId: string, requestId: string | null): Promise<void> {
  try {
    const back = await limitGiveBack(admin, DAILY_CREATE_LIMIT_KEY, limitSubjectId(consumerId), requestId ?? undefined);
    if (!back.ok) console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "limit_give_back_failed", error: back.error }));
  } catch (e) {
    console.error("[consumer-reservation-create]", JSON.stringify({ outcome: "limit_give_back_failed", error: e instanceof Error ? e.message : String(e) }));
  }
}

/** reservation_insert_capped's arguments, all but the reference code, which
 *  each try draws. */
export type CappedInsertArgs = {
  p_consumer_id: string;
  p_place_id: string;
  p_reserved_at: string;
  p_party_size: number;
  p_notes: string | null;
  p_consumer_notify: string;
  p_confirm_notify: string;
  p_guest_first_name: string;
  p_guest_last_name: string;
  p_request_id: string | null;
  p_time_window_minutes: number;
  p_seating: string;
  p_month_start: string;
  p_cap: number | null;
  p_live_since: string;
  /** Test mode was on when the booking was made (MESITA-5921). */
  p_is_test: boolean;
  /** The guest's callback number, written in the insert (MESITA-6192); null = none. */
  p_consumer_phone: string | null;
};

type TicketRow = { id: string } & Record<string, unknown>;

export type CappedInsertResult =
  | { kind: "created"; row: TicketRow }
  | { kind: "replay"; row: TicketRow }
  | { kind: "already_reserved"; reservationId: string | undefined }
  | { kind: "limit"; limit: number | undefined }
  /** reservation_insert_capped made the ticket, but reading it back failed:
   *  the ticket exists and is called, so it is a create (MESITA-6618). */
  | { kind: "created_unread"; reservationId: string; error: string }
  | { kind: "error"; error: string };

/** True when the insert made a new ticket, read back or not: that create
 *  keeps its daily slot (MESITA-6618). Every other outcome gives it back. */
export function madeTicket(result: CappedInsertResult): boolean {
  return result.kind === "created" || result.kind === "created_unread";
}

/**
 * The booking's insert: count, live-ticket check and insert in one locked
 * SQL call (reservation_insert_capped, MESITA-4139). A reference-code
 * collision redraws; anything else stops the loop. The SQL insert does not
 * pass writeReservation, so a new ticket tells the guest's screens here
 * (tellGuestSoon, MESITA-5890), past the answer, as the write door does for
 * every other write. A replayed request made nothing new and tells no one.
 */
export async function insertCapped(
  admin: SupabaseClient,
  args: CappedInsertArgs,
): Promise<CappedInsertResult> {
  let insertError = "insert failed";
  for (let i = 0; i < 3; i++) {
    const { data, error } = await admin.rpc("reservation_insert_capped", {
      ...args,
      p_reference_code: generateReservationCode(),
    });
    if (error) return { kind: "error", error: error.message };
    const result = data as {
      ok?: boolean;
      replay?: boolean;
      id?: string;
      code?: string;
      reservation_id?: string;
      limit?: number;
    } | null;
    if (result?.ok && result.id) {
      const { data: row, error: readErr } = await admin
        .from("reservations")
        .select(TICKET_COLUMNS)
        .eq("id", result.id)
        .maybeSingle();
      if (readErr || !row) {
        // A replay made nothing new; a new ticket exists whatever the read did.
        if (result.replay) return { kind: "error", error: readErr?.message ?? "insert failed" };
        tellGuestSoon(admin, result.id, args.p_consumer_id);
        return { kind: "created_unread", reservationId: result.id, error: readErr?.message ?? "read-back found no row" };
      }
      const ticket = fromPlaceIdRow(row) as TicketRow;
      if (result.replay) return { kind: "replay", row: ticket };
      tellGuestSoon(admin, result.id, args.p_consumer_id);
      return { kind: "created", row: ticket };
    }
    if (result?.code === "reference_taken") continue;
    if (result?.code === "already_reserved") {
      return { kind: "already_reserved", reservationId: result.reservation_id };
    }
    if (result?.code === "reservation_limit_reached") {
      return { kind: "limit", limit: result.limit };
    }
    insertError = result?.code ?? "insert failed";
    break;
  }
  return { kind: "error", error: insertError };
}
