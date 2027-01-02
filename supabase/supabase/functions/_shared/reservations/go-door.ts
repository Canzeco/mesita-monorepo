// Mesita Go's Reservations door (go.mesita.ai/reservations, MESITA-8275).
// Each request makes Mesita phone a restaurant, so a request from Go passes
// its switch and two limits no other caller has: the door's calls in a day,
// and one place's. A request from an app is none of this file's business.
//
// The request's own id is the take's ref: a second press spends nothing. A
// request refused before a ticket exists gives its slots back.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import { type GoCall, goCall } from "../core/go-server.ts";
import { json } from "../core/http.ts";
import { UUID_RE } from "../core/input.ts";
import { limitGiveBack, limitHashKey, type LimitKey, type LimitSubject, limitSubjectHash, limitSubjectId, limitTake } from "../core/limits.ts";

const REFUSED = { ok: false, code: "go_refused", error: "This page can't do that" };
const CLOSED = { ok: false, code: "closed", error: "Reservations aren't open here right now" };
const BUSY = { ok: false, code: "go_limit", error: "Too many requests from here for now. Try again later." };
const FAILED = { ok: false, error: "Couldn't make the reservation. Try again." };

/** The Response that stops a call from Go: no proof, or a closed door. */
export async function goReservationsRefusal(admin: SupabaseClient, call: GoCall): Promise<Response | null> {
  if (call !== "proven") return json(REFUSED, 403);
  return (await flagOn(admin, "go_reservations")) ? null : json(CLOSED, 409);
}

/** Runs `book`, behind Go's door when the request came from Go. */
export async function throughGoDoor(
  req: Request,
  admin: SupabaseClient,
  input: { placeId: string; requestId: string | null },
  book: () => Promise<Response>,
): Promise<Response> {
  const call = goCall(req.headers);
  if (call === "none") return await book();
  const refused = await goReservationsRefusal(admin, call);
  if (refused) return refused;
  const ref = input.requestId;
  if (!ref) return json({ ok: false, error: "request_id required" }, 400);
  if (!UUID_RE.test(input.placeId)) return json({ ok: false, code: "place_not_found", error: "That place isn't available." }, 404);

  const taken: Array<[LimitKey, LimitSubject]> = [];
  const giveBack = async () => {
    for (const [key, subject] of taken) {
      const back = await limitGiveBack(admin, key, subject, ref);
      if (!back.ok) console.error("[go] limit_give_back_failed", key, back.error);
    }
  };
  const limits: Array<[LimitKey, LimitSubject]> = [
    ["go_reservations_per_day", await limitSubjectHash(limitHashKey(), "go-reservations-all")],
    ["go_reservations_per_place_day", limitSubjectId(input.placeId)],
  ];
  for (const [key, subject] of limits) {
    const take = await limitTake(admin, key, subject, ref);
    if (take.status === "allowed") {
      // A repeat's slot is the first press's: never its to give back.
      if (!take.again) taken.push([key, subject]);
      continue;
    }
    await giveBack();
    if (take.status === "refused") return json({ ...BUSY, limit: key, retry_at: take.retryAt }, 429);
    console.error("[go] limit_take_failed", key, take.error);
    return json(FAILED, 500);
  }

  const answer = await book();
  // A 5xx may have left a ticket behind; only a clear refusal made none.
  if (answer.status >= 400 && answer.status < 500) await giveBack();
  return answer;
}
