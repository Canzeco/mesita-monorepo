// Supabase Edge Function — admin-reservations-list
//
// MESITA-3960 (Pato: "in Manage add Reservation to view all the reservation
// tickets"): every reservation ticket, newest first, read-only, for admin's
// Manage › Reservations. Each row carries the table (when, party, the name it
// is under, reference, notes), its state, the place it is at and the guest
// who asked (first name and member number). Test tickets come back flagged,
// never hidden: the operator should see what the test line did.
//
// Body: {} (ignored)
// Response: { ok: true, capped, reservations: AdminReservation[] }
//   AdminReservation = { id, reserved_at, party_size, state, ticket_status,
//     passed, reference_code, notes, guest_first_name, guest_last_name, is_test,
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
//   capped is true only when more than ROW_CAP rows exist.
// Auth: caller's JWT email must be in public.super_admins.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listAllReservations } from "../_shared/admin/reservations-list.ts";

serveJson("admin-reservations-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  return listAllReservations(admin);
});
