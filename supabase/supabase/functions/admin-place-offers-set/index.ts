// Supabase Edge Function — admin-place-offers-set
//
// MESITA-5557 (Genesis M, "Offers override"; A5 build task 2): Mesita
// switches a place's vouchers and Pay Bill off, above the owner's own
// switches, or clears that. The ONE writer of place_settings
// .admin_vouchers_off and .admin_pay_off; the owner's switches are never
// written here, so clearing returns the place to the owner's own settings.
//
// Body:     { place_id, vouchers_off?: boolean, pay_off?: boolean,
//             note?: string (at most 500; required when either is true) }
//           A switch left out stays as it is; at least one is sent.
// Response: { ok: true, place_id, admin_vouchers_off, admin_pay_off,
//             by, at, note }   (the stamp of this write)
// Errors:   bad_request 400 · note_required 400 · not_found 404 ·
//           place_closed 409 (MESITA-5906: reopen it with admin-place-reopen first)
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { setAdminOffers } from "../_shared/business/admin-offers.ts";

serveJson("admin-place-offers-set", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await setAdminOffers(ctx.admin, ctx.user, bodyRes.body, "admin-place-offers-set");
});
