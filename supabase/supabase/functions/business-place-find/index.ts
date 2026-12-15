// Supabase Edge Function — business-place-find
//
// MESITA-3103, Google search MESITA-3112. The Claim screen's search.
//
// `q`: the Name pipeline with Admin's caps (`businessNameItems`; Discovery's
// "Admin & Business Searchbar Pipeline" box): Google Autocomplete + Text Search,
// places only, Google's order, at most 20 rows. A row Mesita holds comes back
// as that Mesita place, with its listing phone masked (so the owner knows
// which number proves it) and the caller's own state on it; archived places
// drop. A Google-only row comes back with its `google_place_id`, for
// business-place-create ("Add and claim").
//
// `place_id`: that one Mesita place (the consumer app's "Is this your
// business?" deep link).
//
// An empty `q` (MESITA-3147): with Discovery's Admin & Business Searchbar
// box set to "Show results on an empty query" (`name.admin.emptyQuery`), the
// preliminary results — Mesita places, most reviewed first, MAX_ROWS — read
// from Mesita only: no Google call, no search budget. Off, it answers none.
//
// `preview_place_id` (MESITA-3138): Google's preview of one Google-only row
// for the Add dialog — one Details read and its first photo, as the consumer
// Generate dialog does (MESITA-2941). Nothing is stored; it takes a slot of
// the same daily budget.
//
// Body: { q?: string, sessionToken?: string, place_id?: uuid, preview_place_id?: string }
// Response: { ok: true, places: [{ id | null, google_place_id | null, name,
//   address, photo, masked_phone, phone_on_listing, mine, claimed_by }] }
//   (+ preliminary: true for the empty-query rows). A `q` under 2 characters
//   answers no places and spends nothing. `place_id` wins, then
//   `preview_place_id` ({ ok: true, preview }), then `q`. The `place_id` read
//   keeps active and paused places only.
// Refusals: 429 `search_budget` (200 Google searches per account a day,
//   business_search_take); preview 404 `preview_not_found` · 502
//   `google_unreachable`; 500 when a read fails.
//
// `claimed_by` (MESITA-3155): when someone else holds the place's owner
// seat, their email masked to `p•••@canzeco.com` (maskEmail), so the claim
// modal can say so and offer Report to Mesita. Null otherwise.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { type FindPlaceBody, findPlaces } from "../_shared/business/claim-search.ts";

serveJson("business-place-find", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;

  const body = await readJsonOr<FindPlaceBody>(req, {});
  return await findPlaces({ env, admin, user }, body);
});
