// The Reserve form's fields for consumer-reservation-create, checked
// (MESITA-5448, MESITA-7061: split from reservation-book.ts).

import { signInPhone } from "../consumers/sign-in-code.ts";
import { json } from "../core/http.ts";
import { readRequestId } from "./reservation-create.ts";
import { DEFAULT_TIME_WINDOW, SEATING_VALUES, TIME_WINDOW_VALUES } from "./reservation-shape.ts";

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
  /** A number to call the guest back on, typed on an older build's Details
   *  step (MESITA-5295). Absent = the account's, read when a call is placed;
   *  "" = no number, so both answers come in the app. */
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
  // The news comes in the app (MESITA-7158): Reserve asks neither a number nor
  // how to tell the guest. a2 phones only for an older build that still sends
  // "call", and never with no number; a place that cancels a confirmed table
  // rings the guest whatever these say.
  const told = (choice: unknown) => callbackPhone !== null && choice === "call" ? "call" : "app";
  const guestNotify = told(body.consumer_notify);
  const confirmNotify = told(body.confirm_notify);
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
