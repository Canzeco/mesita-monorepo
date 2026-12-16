// Supabase Edge Function — admin-commerce-terminate
//
// MESITA-7124: staff end a place's Commerce account for good, with a note. The
// same end as the owner's (business-commerce-terminate), dark behind the same
// `commerce_terminate` flag.
//
// Body:     { place_id, action: "preview" }
//           { place_id, action: "terminate", commerce_account_id,
//             expected_cents, note: string (1 to 500) }
// Response: preview   { ok: true, account: CommerceView }
//           terminate { ok: true, already, account: CommerceView }
// Errors:   as business-commerce-terminate, and note_required 400; owner_only
//           never.
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { handleCommerceTerminate, TERMINATE_OFF, terminateOn } from "../_shared/business/commerce-terminate.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";

serveJson("admin-commerce-terminate", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const note = typeof bodyRes.body.note === "string" ? bodyRes.body.note.trim() || null : null;
  try {
    return await handleCommerceTerminate(admin, { id: user.id, role: "staff", note }, bodyRes.body, "admin-commerce-terminate", (ended) =>
      recordAdminOperatorEvent(admin, {
        verb: "edit",
        outcome: "succeeded",
        placeId: ended.place_id,
        actorUserId: user.id,
        source: "admin-commerce-terminate",
        detail: { action: "terminate_commerce_account", note, commerce_account_id: ended.commerce_account_id, owed_cents: ended.owed_cents },
      }));
  } catch (err) {
    return failWithRequestId("admin-commerce-terminate", "Couldn't end the account. Try again.", err);
  }
});
