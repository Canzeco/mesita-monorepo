import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

import type { GuestPlanView } from "./reserve-plan";

const text = z.string().nullish().catch(null);
const number = z.coerce.number().nullish().catch(null);

/** A place's offered time, pending the guest's pick (the web's
 *  PlaceAlternative / normalizeClientAlternatives). */
export type ReservationAlternative = { time: string; date?: string; note?: string };

export type Reservation = {
  id: string;
  when: string;
  party: number | null;
  /** How flexible the time is; null from an older answer. */
  windowMinutes: ReserveWindow | null;
  state: string;
  notes: string | null;
  placeName: string | null;
  placeId: string | null;
  placePhoto: string | null;
  timezone: string | null;
  reference: string | null;
  /** The status key from the ticket catalog (MESITA-5546); null from an
   *  older answer, which status.ts reads through the catalog's mapper. */
  ticketStatus: string | null;
  /** The instant a pending reservation stops waiting (MESITA-5917): its
   *  time, or an open counter-offer's deadline when that is later. Null on
   *  any other state, and from an older answer. */
  pendingUntil: string | null;
  /** MESITA-5282: what the one status reads (status.ts). */
  attemptsState: string | null;
  /** When a parked call rings next, and how many calls ran: the note under
   *  a pending table says it (notes.ts, the web's reservations-adapter). */
  nextAttemptAt: string | null;
  callAttempts: number;
  /** The terms the place set on a confirmed table (MESITA-4076). */
  confirmedTerms: string | null;
  /** The name the table is under (MESITA-3607). */
  guestName: string;
  offers: number;
  changeState: string | null;
  changeExpiresAt: string | null;
  cancelledBy: string | null;
  /** Why it ended with no table (MESITA-7176); null when the server did not say. */
  endReason: string | null;
  modificationOf: string | null;
  /** MESITA-5385: the place's offered times, to pick one in-app (the web's
   *  ReservationDetailBody showOffers). */
  alternatives: ReservationAlternative[];
  /** MESITA-5385: the change the place asked for, raw (the web's
   *  pendingChangeOf) — undated/unsized fields stay null when that part
   *  of the booking isn't moving. */
  changeReservedAt: string | null;
  changePartySize: number | null;
  changeNote: string | null;
  /** MESITA-787: how a confirmed table reaches the guest — only "app"
   *  needs the in-app "confirm in app" ack. */
  guestNotify: "app" | "call";
  guestConfirmedAt: string | null;
  /** When the guest asked, the place said yes, and it was cancelled: the
   *  ticket's What happened. Null when the server did not say. */
  askedAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
};

/** A raw alternative, string or object (the deleted web guest app's normalizeClientAlternatives):
 *  a bare string like "7:30 PM or later" still yields a pickable time. */
function normalizeAlternatives(raw: unknown): ReservationAlternative[] {
  if (!Array.isArray(raw)) return [];
  const out: ReservationAlternative[] = [];
  for (const item of raw.slice(0, 8)) {
    if (typeof item === "string") {
      const t = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(item);
      if (t) out.push({ time: `${t[1].padStart(2, "0")}:${t[2]}`, note: item.trim() });
      continue;
    }
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      const time = typeof o.time === "string" ? o.time : "";
      const date = typeof o.date === "string" ? o.date : undefined;
      const note = typeof o.note === "string" ? o.note : undefined;
      if (time || note) out.push({ time, ...(date ? { date } : {}), ...(note ? { note } : {}) });
    }
  }
  return out;
}

const rowSchema = z
  .object({
    id: z.string(),
    reserved_at: text,
    party_size: number,
    time_window_minutes: z.union([z.literal(0), z.literal(30), z.literal(60)]).nullish().catch(null),
    state: text,
    notes: text,
    reference_code: text,
    attempts_state: text,
    next_attempt_at: text,
    call_attempts: number,
    confirmed_terms: text,
    guest_first_name: text,
    guest_last_name: text,
    ticket_status: text,
    pending_until: text,
    alternatives: z.array(z.unknown()).nullish().catch(null),
    change_state: text,
    change_expires_at: text,
    change_reserved_at: text,
    change_party_size: number,
    change_note: text,
    consumer_notify: text,
    consumer_confirmed_at: text,
    created_at: text,
    confirmed_at: text,
    cancelled_at: text,
    cancelled_by: text,
    end_reason: text,
    modification_of: text,
    place: z
      .object({
        id: text,
        name: text,
        timezone: text,
        photos: z.array(z.string()).nullish().catch(null),
      })
      .nullish()
      .catch(null),
  })
  .transform(
    (row): Reservation => ({
      id: row.id,
      when: row.reserved_at ?? "",
      party: row.party_size ?? null,
      windowMinutes: row.time_window_minutes ?? null,
      state: row.state ?? "",
      notes: row.notes ?? null,
      placeName: row.place?.name ?? null,
      placeId: row.place?.id ?? null,
      placePhoto: row.place?.photos?.[0] ?? null,
      timezone: row.place?.timezone ?? null,
      reference: row.reference_code ?? null,
      ticketStatus: row.ticket_status ?? null,
      pendingUntil: row.pending_until ?? null,
      attemptsState: row.attempts_state ?? null,
      nextAttemptAt: row.next_attempt_at ?? null,
      callAttempts: row.call_attempts ?? 0,
      confirmedTerms: row.confirmed_terms ?? null,
      guestName: [row.guest_first_name, row.guest_last_name].map((part) => (part ?? "").trim()).filter(Boolean).join(" "),
      offers: row.alternatives?.length ?? 0,
      changeState: row.change_state ?? null,
      changeExpiresAt: row.change_expires_at ?? null,
      cancelledBy: row.cancelled_by ?? null,
      endReason: row.end_reason ?? null,
      modificationOf: row.modification_of ?? null,
      alternatives: normalizeAlternatives(row.alternatives),
      changeReservedAt: row.change_reserved_at ?? null,
      changePartySize: row.change_party_size ?? null,
      changeNote: row.change_note ?? null,
      guestNotify: row.consumer_notify === "app" ? "app" : "call",
      guestConfirmedAt: row.consumer_confirmed_at ?? null,
      askedAt: row.created_at ?? null,
      confirmedAt: row.confirmed_at ?? null,
      cancelledAt: row.cancelled_at ?? null,
    }),
  );

/** Which of the guest's bookings to read: "upcoming" is pending or
 *  confirmed, "past" the finished ones, "all" both (the deleted web guest app's apiListReservations). */
export type ReservationScope = "upcoming" | "past" | "all";

export type ListArgs = { scope?: ReservationScope; limit?: number; id?: string };

export function listReservations(args: ListArgs = {}, signal?: AbortSignal): Promise<Reservation[]> {
  const body = {
    scope: args.scope ?? "all",
    ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
    ...(args.id ? { id: args.id } : {}),
  };
  return callEdge("consumer-reservations-list", body, z.object({ reservations: z.array(rowSchema).catch([]) }), {
    signal,
  }).then((answer) => answer.reservations);
}

/** One reservation by id (the deleted web guest app's useReservationById): the id filter
 *  first, then, from a function that has not learned it yet (it answers with
 *  the oldest row), the wide read, so the page never reads missing. Null when
 *  it is not on the guest's account. */
export async function getReservation(id: string, signal?: AbortSignal): Promise<Reservation | null> {
  const one = await listReservations({ scope: "all", limit: 1, id }, signal);
  const hit = one.find((row) => row.id === id);
  if (hit) return hit;
  const wide = await listReservations({ scope: "all", limit: 200 }, signal);
  return wide.find((row) => row.id === id) ?? null;
}

export type ReserveWindow = 0 | 30 | 60;

export type ReserveInput = {
  placeId: string;
  reservedAt: string;
  partySize: number;
  notes: string;
  firstName: string;
  lastName: string;
  requestId: string;
  windowMinutes: ReserveWindow;
};

/** No phone and no App or App + call (MESITA-7158): the answer comes in the
 *  app, with a push. The server reads a request without them as app only. */
export async function createReservation(input: ReserveInput): Promise<string> {
  const notes = input.notes.trim();
  const answer = await callEdge(
    "consumer-reservation-create",
    {
      project_id: input.placeId,
      reserved_at: input.reservedAt,
      party_size: input.partySize,
      first_name: input.firstName.trim(),
      last_name: input.lastName.trim(),
      request_id: input.requestId,
      time_window_minutes: input.windowMinutes,
      ...(notes ? { notes } : {}),
    },
    z.object({ reservation: z.object({ id: z.string() }) }),
    { mutation: true },
  );
  return answer.reservation.id;
}

/** What a reschedule moves: only what the guest changed (the web's
 *  rescheduleChanges; the note since MESITA-6292). */
export type RescheduleChanges = { reservedAt?: string; partySize?: number; notes?: string; windowMinutes?: ReserveWindow };

/** The fields that differ from the booked table, or null when nothing does
 *  (the button waits, nothing is sent). A note counts once trimmed. How
 *  flexible goes with any change; alone it is one only while the place has
 *  not answered: a table already held has no window left to widen. */
export function rescheduleChanges(
  booked: { reservedAt: string; party: number | null; notes?: string | null; windowMinutes?: ReserveWindow | null; held?: boolean },
  picked: { reservedAt: string | null; party: number; notes?: string; windowMinutes?: ReserveWindow },
): RescheduleChanges | null {
  const patch: RescheduleChanges = {};
  if (picked.reservedAt && Date.parse(picked.reservedAt) !== Date.parse(booked.reservedAt)) patch.reservedAt = picked.reservedAt;
  if (picked.party !== booked.party) patch.partySize = picked.party;
  if (picked.notes !== undefined && picked.notes.trim() !== (booked.notes ?? "").trim()) patch.notes = picked.notes;
  const changed = Object.keys(patch).length > 0;
  const wider = !booked.held && picked.windowMinutes !== undefined && picked.windowMinutes !== (booked.windowMinutes ?? picked.windowMinutes);
  if (!changed && !wider) return null;
  if (picked.windowMinutes !== undefined) patch.windowMinutes = picked.windowMinutes;
  return patch;
}

export async function updateReservation(id: string, changes: RescheduleChanges): Promise<void> {
  await callEdge(
    "consumer-reservation-update",
    {
      reservation_id: id,
      ...(changes.reservedAt ? { reserved_at: changes.reservedAt } : {}),
      ...(typeof changes.partySize === "number" ? { party_size: changes.partySize } : {}),
      ...(changes.notes !== undefined ? { notes: changes.notes } : {}),
      ...(changes.windowMinutes !== undefined ? { time_window_minutes: changes.windowMinutes } : {}),
    },
    z.object({}),
    { mutation: true },
  );
}

export async function cancelReservation(id: string): Promise<void> {
  await callEdge("consumer-reservation-cancel", { reservation_id: id }, z.object({}), { mutation: true });
}

/** Accept confirmation, a place-offered time, or the in-app "confirm in
 *  app" ack — no a2 call needed (MESITA-787, the deleted web guest app's apiConfirmReservation).
 *  newDate/newTime pick one of `alternatives`; omitted, this is the ack. */
export async function confirmReservation(id: string, args: { newDate?: string; newTime?: string } = {}): Promise<void> {
  try {
    await callEdge(
      "consumer-reservation-confirm",
      {
        reservation_id: id,
        ...(args.newDate ? { new_date: args.newDate } : {}),
        ...(args.newTime ? { new_time: args.newTime } : {}),
      },
      z.object({}),
      { mutation: true },
    );
  } catch (err) {
    // A second tap on the time the first tap confirmed: the table is there,
    // so the guest sees it confirmed, not an error (MESITA-5944).
    if (err instanceof EdgeError && err.code === ALREADY_CONFIRMED_CODE) return;
    throw err;
  }
}

/** consumer-reservation-confirm's answer to a repeat pick of the time
 *  already confirmed (supabase/.../reservations/reservation-answer.ts
 *  ALREADY_CONFIRMED_CODE; change them together). */
const ALREADY_CONFIRMED_CODE = "already_confirmed";

/** Accept or decline the change the place asked for (MESITA-4073, the
 *  web's apiAnswerReservationChange). A decline keeps the original table
 *  and Mesita tells the place. */
export async function answerReservationChange(id: string, accept: boolean): Promise<void> {
  await callEdge(
    "consumer-reservation-confirm",
    { reservation_id: id, change: accept ? "accept" : "decline" },
    z.object({}),
    { mutation: true },
  );
}

// THE DUPLICATE-TABLE GUARD (MESITA-3640/5383): the server's own codes off
// consumer-reservation-create (supabase/supabase/functions/_shared/
// reservation-create.ts and reservation-cap.ts), so a submit that slips past
// the client-side check still reads right. Change the two files together.
export const ALREADY_RESERVED_CODE = "already_reserved";
/** The catalog keys of the two refusals' sentences (MESITA-5833). */
export const ALREADY_RESERVED_MESSAGE = "bookings.reserve.alreadyReserved";
export const RESERVATION_LIMIT_CODE = "reservation_limit_reached";
export const RESERVATION_LIMIT_MESSAGE = "bookings.reserve.limitReached";
/** The daily create limit (MESITA-6606/6618) answers with the monthly cap's
 *  code plus `window: "day"` and `retry_at`, so older builds still read it
 *  as a cap refusal. These are its sentences: with the time a slot frees,
 *  and without one when the server sent none. */
export const DAILY_LIMIT_MESSAGE = "bookings.reserve.limitReachedToday";
export const DAILY_LIMIT_LATER_MESSAGE = "bookings.reserve.limitReachedTodayLater";

/** A limit refusal off consumer-reservation-create that is the daily one:
 *  `retryAt` is when a slot frees (ISO), or null when unread. Anything else,
 *  including the monthly cap, is null. */
export function dailyLimitRefusal(code: string, body: Record<string, unknown>): { retryAt: string | null } | null {
  if (code !== RESERVATION_LIMIT_CODE || body.window !== "day") return null;
  const at = typeof body.retry_at === "string" && Number.isFinite(Date.parse(body.retry_at)) ? body.retry_at : null;
  return { retryAt: at };
}

const planSchema = z.object({
  plan: z.enum(["free", "premium"]).catch("free"),
  granted: z.boolean().catch(false),
  cap: z.number().catch(0),
  used: z.number().catch(0),
  price_cents: z.number().catch(0),
  currency: z.string().catch("mxn"),
  paid_until: z.string().nullable().catch(null),
  cancel_at_period_end: z.boolean().catch(false),
  confirmed: z.enum(["paid", "pending", "failed"]).nullish().transform((v) => v ?? undefined).catch(undefined),
  cap_lifted: z.boolean().nullish().transform((v) => v ?? undefined).catch(undefined),
  cap_override: z.boolean().nullish().transform((v) => v ?? undefined).catch(undefined),
  test_call: z.boolean().nullish().transform((v) => v ?? undefined).catch(undefined),
});

/** The plan read (MESITA-4393/5383, consumer-plan-get), `light` so it skips
 *  Stripe unless a sync is already due. `sessionId` is Checkout's return
 *  (`?plan=cs_…`, MESITA-6289): the answer then carries `confirmed`. */
export function getPlan(opts: { light?: boolean; sessionId?: string | null; signal?: AbortSignal } = {}): Promise<GuestPlanView> {
  const body: Record<string, unknown> = {};
  if (opts.light) body.light = true;
  if (opts.sessionId) body.session_id = opts.sessionId;
  return callEdge("consumer-plan-get", body, planSchema, { signal: opts.signal });
}

