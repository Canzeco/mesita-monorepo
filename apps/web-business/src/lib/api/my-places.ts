"use server";

// The places a person owns (MESITA-7554; organizations held them before): the
// Places page, transferring a place to another person, taking one out, and
// answering who asks to join. Server actions over business-my-places-get,
// business-place-transfer, business-place-remove and
// business-join-request-decide; the shared core is lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { InviteRole } from "@/lib/api/team";

export type OwnedPlace = {
  place_id: string;
  name: string | null;
  photo: string | null;
  /** It sells credit today, which a new owner must sign for again. */
  sells?: boolean;
  /** Guests reported it and nobody answered yet (MESITA-7658). */
  reported?: { signal: "closed" | "credits"; since: string } | null;
  /** The owner is taking it out. `commerce` (MESITA-7658): the status of the
   *  Commerce account that must end, or be paid, before the place leaves;
   *  null or absent when nothing of it is in the way. */
  closing?: { since: string; owed_cents: number; currency: string | null; commerce?: string | null } | null;
  /** Its owner offered it to this email, who has not answered. `opens_at`:
   *  from when they can accept (24 hours after the offer); `ends_at`: when the
   *  offer ends. Both absent from an older server. */
  move?: { email: string; offered_at: string; opens_at?: string; ends_at?: string } | null;
  /** What guests hold there now (MESITA-7477). `blocked`: it cannot be
   *  offered, because they hold credit or a payment is on its way. Null or
   *  absent: not known. */
  credit?: { owed_cents: number; currency: string | null; blocked: boolean } | null;
};
export type JoinRequest = { id: string; email: string | null; method: "phone_code" | "review"; place_id: string; place: string | null; created_at: string };
/** A place another person offered the caller. */
export type PlaceOffer = {
  place_id: string;
  name: string | null;
  photo: string | null;
  from: string | null;
  offered_at: string;
  opens_at?: string;
  ends_at?: string;
  /** What guests hold there now; null or absent: not known. */
  owed_cents?: number | null;
  currency?: string | null;
};

type MyPlacesPage = {
  places: OwnedPlace[];
  requests: JoinRequest[];
  offers: PlaceOffer[];
};

export async function getMyPlaces(): Promise<Result<MyPlacesPage>> {
  const r = await efInvoke<MyPlacesPage & { ok: true }>("business-my-places-get", {});
  return r.ok ? { ok: true, data: { places: r.data.places ?? [], requests: r.data.requests ?? [], offers: r.data.offers ?? [] } } : fail(r);
}

/** Someone who proved they work at one of your places: let in with a role, or turned down. */
export async function decideJoinRequest(requestId: string, role: InviteRole | null): Promise<Result<null>> {
  const r = await efInvoke<{ ok: true }>("business-join-request-decide", role ? { request_id: requestId, action: "accept", role } : { request_id: requestId, action: "decline" });
  return r.ok ? { ok: true, data: null } : fail(r);
}

type MoveChange =
  | { action: "offer"; email: string }
  | { action: "cancel" | "decline" }
  /** `owed_cents` and `currency`: the guest credit the Accept dialog showed. */
  | { action: "accept"; owed_cents?: number; currency?: string };
export type MoveRefusal = {
  ok: false;
  error: string;
  code: string | null;
  /** 500: the server could not say whether it changed anything. */
  status: number;
  /** With `changed` and `credit`: what guests hold now. */
  owed_cents?: number;
  currency?: string | null;
};

/** One place to another person (MESITA-7469, MESITA-7477): its owner offers
 *  it to an email, and the person signed in with that email accepts, from 24
 *  hours later, or declines. `email_sent` false: the offer is saved and its
 *  email did not go. */
export async function transferPlace(
  placeId: string,
  change: MoveChange,
): Promise<{ ok: true; data: { email_sent: boolean | null } } | MoveRefusal> {
  const r = await efInvoke<{ ok: true; email_sent?: boolean }>("business-place-transfer", { place_id: placeId, ...change });
  if (r.ok) return { ok: true, data: { email_sent: r.data.email_sent ?? null } };
  const body = (r.data ?? {}) as { owed_cents?: unknown; currency?: unknown };
  return {
    ok: false, error: r.error, code: r.code, status: r.status,
    ...(typeof body.owed_cents === "number" ? { owed_cents: body.owed_cents, currency: typeof body.currency === "string" ? body.currency : null } : {}),
  };
}

/** Answers "guests reported your place": it is open (MESITA-7658). */
export async function answerPlaceOpen(placeId: string): Promise<Result<{ answered: number }>> {
  const r = await efInvoke<{ answered: number }>("business-place-signal-answer", { place_id: placeId });
  return r.ok ? { ok: true, data: { answered: r.data.answered } } : fail(r);
}

/** Takes a place out, or stops taking it out. `closing`: guests hold credit. */
export async function removePlace(
  placeId: string,
  action: "close" | "cancel",
): Promise<Result<{ outcome: "removed" | "closing" | "open" }>> {
  const r = await efInvoke<{ outcome: "removed" | "closing" | "open" }>("business-place-remove", { place_id: placeId, action });
  return r.ok ? { ok: true, data: { outcome: r.data.outcome } } : fail(r);
}
