// Supabase Edge Function — admin-reservations-list
//
// MESITA-3960 (Pato: "in Manage add Reservation to view all the reservation
// tickets"): every reservation ticket, newest first, read-only, for admin's
// Manage › Reservations. Each row carries the table (when, party, the name it
// is under, reference, notes), its state, the place it is at and the guest
// who asked (first name and member number). Test tickets come back flagged,
// never hidden: the operator should see what the test line did.
//
// Body: { consumer_id?: uuid, before?: { created_at, id } } (MESITA-7325):
//   one guest's tickets, and the last row already shown, to read the next
//   500 older ones. Both optional; a malformed one is a 400.
// Response: { ok: true, capped, reservations: AdminReservation[] }
//   AdminReservation = { id, reserved_at, party_size, state, ticket_status,
//     reference_code, notes, guest_first_name, guest_last_name, is_test,
//     attempts_state, calls, created_at, confirmed_at, cancelled_at,
//     consumer_id, consumer_first_name, member_number,
//     place: { id, slug, name, timezone } | null }
//   ticket_status is the ticket's one status from the catalog
//   (_shared/tickets/catalog.ts): pending | calling | confirmed | declined |
//   cancelled | expired | completed.
//   calls is the ticket's four legs in call order (MESITA-5562):
//     { leg: booking | guest_call | notice | reminder, subkind, status,
//       note, entries: [{ n, started_at, conversation_id, result, ended_at,
//       duration_secs, outcome, summary }] }, one entry per call, oldest
//     first. `note` is that leg's own last line. A call logged before
//     MESITA-5562 carries only the first four fields.
//   capped is true when older rows exist past this page of ROW_CAP.
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listAllReservations, readReservationListFilter } from "../_shared/admin/reservations-list.ts";
import { json } from "../_shared/core/http.ts";

serveJson("admin-reservations-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const filter = readReservationListFilter(await req.json().catch(() => ({})));
  if ("error" in filter) return json({ ok: false, error: filter.error }, 400);
  return listAllReservations(admin, filter);
});
