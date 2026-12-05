import { z } from "zod";

import { callEdge } from "@/lib/edge";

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
  /** MESITA-5282: what the one status reads (status.ts). */
  attemptsState: string | null;
  offers: number;
  changeState: string | null;
  changeExpiresAt: string | null;
  cancelledBy: string | null;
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
};

/** A raw alternative, string or object (the web's normalizeClientAlternatives):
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
    state: text,
    notes: text,
    reference_code: text,
    attempts_state: text,
    ticket_status: text,
    alternatives: z.array(z.unknown()).nullish().catch(null),
    change_state: text,
    change_expires_at: text,
    change_reserved_at: text,
    change_party_size: number,
    change_note: text,
    consumer_notify: text,
    consumer_confirmed_at: text,
    cancelled_by: text,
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
      state: row.state ?? "",
      notes: row.notes ?? null,
      placeName: row.place?.name ?? null,
      placeId: row.place?.id ?? null,
      placePhoto: row.place?.photos?.[0] ?? null,
      timezone: row.place?.timezone ?? null,
      reference: row.reference_code ?? null,
      ticketStatus: row.ticket_status ?? null,
      attemptsState: row.attempts_state ?? null,
      offers: row.alternatives?.length ?? 0,
      changeState: row.change_state ?? null,
      changeExpiresAt: row.change_expires_at ?? null,
      cancelledBy: row.cancelled_by ?? null,
      modificationOf: row.modification_of ?? null,
      alternatives: normalizeAlternatives(row.alternatives),
      changeReservedAt: row.change_reserved_at ?? null,
      changePartySize: row.change_party_size ?? null,
      changeNote: row.change_note ?? null,
      guestNotify: row.consumer_notify === "app" ? "app" : "call",
      guestConfirmedAt: row.consumer_confirmed_at ?? null,
    }),
  );

export function listReservations(signal?: AbortSignal): Promise<Reservation[]> {
  return callEdge("consumer-reservations-list", { scope: "all" }, z.object({ reservations: z.array(rowSchema).catch([]) }), {
    signal,
  }).then((answer) => answer.reservations);
}

export type ReserveNotify = "app" | "call";
export type ReserveWindow = 0 | 30 | 60;

export type ReserveInput = {
  placeId: string;
  reservedAt: string;
  partySize: number;
  notes: string;
  firstName: string;
  lastName: string;
  requestId: string;
  onConfirm: ReserveNotify;
  onReject: ReserveNotify;
  windowMinutes: ReserveWindow;
};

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
      consumer_notify: input.onReject,
      confirm_notify: input.onConfirm,
      time_window_minutes: input.windowMinutes,
      ...(notes ? { notes } : {}),
    },
    z.object({ reservation: z.object({ id: z.string() }) }),
    { mutation: true },
  );
  return answer.reservation.id;
}

export async function updateReservation(id: string, reservedAt: string, partySize: number): Promise<void> {
  await callEdge(
    "consumer-reservation-update",
    { reservation_id: id, reserved_at: reservedAt, party_size: partySize },
    z.object({}),
    { mutation: true },
  );
}

export async function cancelReservation(id: string): Promise<void> {
  await callEdge("consumer-reservation-cancel", { reservation_id: id }, z.object({}), { mutation: true });
}

/** Accept confirmation, a place-offered time, or the in-app "confirm in
 *  app" ack — no a2 call needed (MESITA-787, the web's apiConfirmReservation).
 *  newDate/newTime pick one of `alternatives`; omitted, this is the ack. */
export async function confirmReservation(id: string, args: { newDate?: string; newTime?: string } = {}): Promise<void> {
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
}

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
export const ALREADY_RESERVED_MESSAGE =
  "You already have a reservation here. Change or cancel it first.";
export const RESERVATION_LIMIT_CODE = "reservation_limit_reached";
export const RESERVATION_LIMIT_MESSAGE =
  "You've reached this month's reservation limit.";

const planSchema = z.object({
  plan: z.enum(["free", "premium"]).catch("free"),
  granted: z.boolean().catch(false),
  cap: z.number().catch(0),
  used: z.number().catch(0),
  price_cents: z.number().catch(0),
  currency: z.string().catch("usd"),
  paid_until: z.string().nullable().catch(null),
  cancel_at_period_end: z.boolean().catch(false),
  confirmed: z.enum(["paid", "pending", "failed"]).nullish().transform((v) => v ?? undefined).catch(undefined),
  cap_lifted: z.boolean().nullish().transform((v) => v ?? undefined).catch(undefined),
  cap_override: z.boolean().nullish().transform((v) => v ?? undefined).catch(undefined),
  test_call: z.boolean().nullish().transform((v) => v ?? undefined).catch(undefined),
});

/** The reserve flow's plan read (MESITA-4393/5383, consumer-plan-get),
 *  `light` so it skips Stripe unless a sync is already due. */
export function getPlan(opts: { light?: boolean; signal?: AbortSignal } = {}): Promise<GuestPlanView> {
  return callEdge("consumer-plan-get", opts.light ? { light: true } : {}, planSchema, { signal: opts.signal });
}

/** Starts (or resumes) Mesita One's Stripe Checkout; the screen opens the
 *  url in the in-app browser sheet (lib/open-web-flow.ts), never natively —
 *  there is no Stripe Checkout SDK in this app (MESITA-5383). */
export function startPlan(returnUrl: string): Promise<{ url?: string; resumed?: boolean }> {
  return callEdge(
    "consumer-plan-start",
    { return_url: returnUrl },
    z.object({ url: z.string().optional(), resumed: z.boolean().optional() }),
    { mutation: true },
  );
}

/** mesita.ai's own Reserve page for this place, pro=1 so it would show the
 *  Pro step itself if the guest lands there instead of back in the app
 *  (the EF's isAllowedReturnUrl only takes an https mesita.ai address). */
export function webReserveProUrl(placeId: string): string {
  return `https://mesita.ai/place/${placeId}/reserve?pro=1`;
}
