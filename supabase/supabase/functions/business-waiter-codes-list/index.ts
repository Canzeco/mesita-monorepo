// Supabase Edge Function — business-waiter-codes-list
//
// MESITA-5767 (Genesis E1, point 3): a place's waiter codes for the Business
// Console. Any member who can open the place (owner, editor, Mesita staff)
// lists them. Never the code, never its hash: a code is shown once, by
// business-waiter-code-save, when it is made.
//
// Body: { place_id }
// Response: { ok: true, codes: [{ id, name, disabled, created_at, bills_30d }] }
//           newest first; bills_30d = bills the code handled in the last 30 days,
//           every code's count in one read (waiter_code_bills, MESITA-5897)
// Errors: bad_request 400 · not_found 404 (no such place for you)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { waiterCodesListDoor } from "../_shared/business/waiter-codes.ts";

serveJson("business-waiter-codes-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await waiterCodesListDoor(ctx.admin, ctx.user, bodyRes.body);
});
