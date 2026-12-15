// Supabase Edge Function — consumer-reservations-list (product caller)
//
// Authenticated read of the caller's reservations. Returns booking
// metadata joined with the place summary — NO discount /
// money fields, because the entity split's contract is that the
// reservation card never carries financial info. The reservation has no
// discount surface at all: a reward comes from showing up, and the rates
// live on the visit ticket.
//
// Each row carries `ticket_status`, its one status from the ticket catalog
// (_shared/tickets/catalog.ts): pending | calling | confirmed | declined |
// cancelled | expired | completed. `state` and `attempts_state` stay.
//
// GET reads the defaults; POST body: { scope?: "upcoming" (default) | "past"
// | "all", limit?: 1..200 (default 50), id?: uuid (one ticket, never cut by
// limit) }. upcoming = pending or confirmed tickets whose slot is at most 4
// hours gone (PASSED_GRACE_MS); past = declined, cancelled and other ended
// tickets, plus live ones whose slot passed longer ago. Test-mode tickets
// (is_test) are listed like any other (_shared/reservations/reservation-list.ts).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clampIntRange, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listGuestReservations, type ReservationListScope } from "../_shared/reservations/reservation-list.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

type Body = { limit?: number; scope?: ReservationListScope; id?: string };

serveJson("consumer-reservations-list", async (req) => {
  const ctx = await requireConsumerRequest(req, { methods: ["GET", "POST"] });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const consumerId = user.id;

  let limit = DEFAULT_LIMIT;
  let scope: ReservationListScope = "upcoming";
  let id: string | undefined;
  if (req.method === "POST") {
    const body = await readJsonOr<Body>(req, {});
    if (typeof body.limit === "number") {
      limit = clampIntRange(body.limit, 1, MAX_LIMIT);
    }
    if (body.scope === "past" || body.scope === "all") scope = body.scope;
    // One ticket by id: the reservation page reads its own row, not the first 200.
    if (isUuid(body.id)) id = body.id;
  }

  return await listGuestReservations(admin, consumerId, scope, limit, id);
});
