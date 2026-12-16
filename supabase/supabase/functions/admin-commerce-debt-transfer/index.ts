// Supabase Edge Function — admin-commerce-debt-transfer
//
// MESITA-7128: staff record that a place paid its Commerce debt by bank
// transfer, outside Stripe. The account settles at once, because a person saw
// the money. There is no undo. Dark behind the `commerce_terminate` flag.
//
// Body:     { place_id, commerce_account_id, amount_cents, reference: string
//             (1 to 200), note: string (1 to 500) }
//           amount_cents is the whole debt: a transfer carries no card fee.
// Response: { ok: true, already }   (already: this reference was recorded)
// Errors:   not_available 404 (the flag) · bad_request, reference_required,
//           note_required 400 · no_account 404 · not_ended, other_mode,
//           already_paid, payment_in_review, payment_open 409 ·
//           amount_mismatch 409 { owed_cents, currency }
// Auth:     super_admins only (requireAdminRequest).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { recordDebtTransfer } from "../_shared/business/commerce-debt.ts";
import { TERMINATE_OFF, terminateOn } from "../_shared/business/commerce-terminate.ts";
import { recordAdminOperatorEvent } from "../_shared/places/admin-operator-events.ts";

serveJson("admin-commerce-debt-transfer", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  try {
    const done = await recordDebtTransfer(admin, user.id, bodyRes.body);
    if (!done.ok) return done.response;
    const { already, place_id, ...detail } = done.result;
    console.log("[admin-commerce-debt-transfer]", JSON.stringify({ place_id, commerce_account_id: detail.commerce_account_id, amount_cents: detail.amount_cents, already, by: user.id }));
    if (!already) {
      await recordAdminOperatorEvent(admin, {
        verb: "edit",
        outcome: "succeeded",
        placeId: place_id,
        actorUserId: user.id,
        source: "admin-commerce-debt-transfer",
        detail: { action: "record_debt_transfer", ...detail },
      });
    }
    return json({ ok: true, already });
  } catch (err) {
    return failWithRequestId("admin-commerce-debt-transfer", "Couldn't record the transfer. Try again.", err);
  }
});
