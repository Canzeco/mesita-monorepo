// Supabase Edge Function — business-waiter-code-save
//
// MESITA-5767 (Genesis E1, point 3): the owner creates one code per waiter
// and names it; renames it, disables or re-enables it, or issues new digits
// for the same name. Only who manages the place (the owner, Mesita staff).
//
// Mesita draws the 4 digits; digits an active code of the place holds are
// drawn again. The clear code is in this response on create and on
// new_code: true, and never again (the table keeps a keyed hash). The log
// line names who saved what, never the code.
//
// Body: { place_id, id?, name?, disabled?, new_code? }
//   no id   create: name required
//   id      name renames · disabled true/false · new_code true = new digits
// Response: { ok: true, outcome: "created" | "saved",
//             waiter_code: { id, name, disabled, created_at }, digits? }
// Errors: bad_request · name_required · name_too_long 400 · owner_only 403 ·
//         not_found 404 (no such place for you) · gone 404 (no such code) ·
//         too_many 409 (50 active codes; waiter_code_save counts them under
//         its per-place lock, MESITA-5897) · code_taken 409 (re-enabling into
//         digits another active code took meanwhile: issue a new code) ·
//         draws_exhausted 500 (every draw of fresh digits was taken: try again)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { waiterCodeSaveDoor } from "../_shared/business/waiter-codes.ts";

serveJson("business-waiter-code-save", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await waiterCodeSaveDoor(ctx.admin, ctx.env.serviceKey, ctx.user, bodyRes.body);
});
