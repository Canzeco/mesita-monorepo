// Supabase Edge Function — admin-commerce-collection
//
// MESITA-7130: staff send an ended, unpaid Commerce account to an agency or a
// law firm, take it back, say the money could not be recovered (MESITA-7180),
// and write down the notices they gave by hand. Only not_recovered sends
// anything: its guests are told. Nothing moves by itself. Dark behind the
// `commerce_terminate` flag.
//
// Body:     { place_id, commerce_account_id, action }, and by action:
//             "read"
//             "send"       agency: string (1 to 200), note: string (1 to 1000)
//             "take_back"  note
//             "not_recovered"  note. In collection only; take_back undoes it
//             "notice"     sent_to: "owner" | "guarantor",
//                          how: "phone" | "email" | "letter",
//                          sent_on: "YYYY-MM-DD" (today or before), note
// Response: { ok: true, collection: { status, not_recovered_at, has_guarantor,
//             events: [{ kind: "sent" | "taken_back" | "not_recovered" |
//                        "case_file", agency,
//                        note, by_email, at }],
//             notices: [{ sent_to, how, sent_on, note, by_email, at }] } }
// Errors:   bad_request, agency_required, note_required, bad_date 400 ·
//           not_available (the flag), no_account 404 · not_ended,
//           not_payment_due, not_in_collection, already_not_recovered,
//           payment_in_review, no_guarantor 409
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { handleCollection } from "../_shared/business/commerce-collection.ts";
import { TERMINATE_OFF, terminateOn } from "../_shared/business/commerce-terminate.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";

serveJson("admin-commerce-collection", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    return await handleCollection(admin, user.id, bodyRes.body, async ({ place_id, action, ...detail }) => {
      await recordAdminOperatorEvent(admin, {
        verb: "edit",
        outcome: "succeeded",
        placeId: place_id,
        actorUserId: user.id,
        source: "admin-commerce-collection",
        detail: { action: `commerce_collection_${action}`, ...detail },
      });
    });
  } catch (err) {
    return failWithRequestId("admin-commerce-collection", "Couldn't save that. Try again.", err);
  }
});
