// Supabase Edge Function — admin-commerce-account-open
//
// MESITA-7123: staff open a place's next Commerce account. Refused unless the
// last one is settled, the place is not closed and Google says it is
// operating. The new account starts empty; the owner confirms Stripe and signs
// again before it sells. No money moves.
//
// Body:     { place_id, note: string (1 to 500) }
// Response: { ok: true, place_id, commerce_account_id, number, opened_at, note }
// Errors:   bad_request 400 · note_required 400 · not_found 404 ·
//           no_account 409 · already_open 409 · not_settled 409 ·
//           place_closed 409 · not_operating 409
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { openCommerceAccount } from "../_shared/admin/commerce-account-open.ts";

serveJson("admin-commerce-account-open", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await openCommerceAccount(ctx.admin, ctx.user, bodyRes.body, "admin-commerce-account-open");
});
