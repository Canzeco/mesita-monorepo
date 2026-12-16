// Supabase Edge Function — admin-commerce-case-file
//
// MESITA-7130: the case file of an ended Commerce account, for an agency or a
// lawyer: one HTML page that opens and prints without Mesita. Each download is
// written in the account's history with who and when. It carries no guest, no
// amount per guest, no Stripe id and no bank reference
// (_shared/business/case-file.ts). Dark behind the `commerce_terminate` flag.
//
// Body:     { place_id, commerce_account_id, lang: "es" | "en" }
// Response: { ok: true, filename, html }
// Errors:   bad_request 400 · not_available (the flag), no_account 404 ·
//           not_ended 409
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { handleCaseFile } from "../_shared/business/commerce-collection.ts";
import { TERMINATE_OFF, terminateOn } from "../_shared/business/commerce-terminate.ts";

serveJson("admin-commerce-case-file", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    return await handleCaseFile(admin, user.id, bodyRes.body);
  } catch (err) {
    return failWithRequestId("admin-commerce-case-file", "Couldn't make the case file. Try again.", err);
  }
});
