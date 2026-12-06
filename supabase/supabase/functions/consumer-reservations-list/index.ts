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
// Defaults to upcoming + recently completed; pass `scope: "past"` for
// archived bookings.
//
// Deploy: supabase functions deploy consumer-reservations-list

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { clampIntRange, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { listGuestReservations, type ReservationListScope } from "../_shared/reservations/reservation-list.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
    if (typeof body.id === "string" && UUID.test(body.id)) id = body.id;
  }

  return await listGuestReservations(admin, consumerId, scope, limit, id);
});
