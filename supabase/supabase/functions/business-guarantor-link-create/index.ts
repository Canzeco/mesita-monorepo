// Supabase Edge Function — business-guarantor-link-create
//
// MESITA-7125: the owner makes the link a guarantor signs the Commerce agreement
// with, and shares it themselves; Mesita sends nothing. Calling it again
// replaces the link, and the old one stops working at once, until the
// guarantor signs. The link is answered once: only its hash is stored.
//
// Body:     { place_id: uuid }
// Response: { ok: true, url, guarantor: { required, state, invited_at,
//             signed_at, legal_name, blocks_sales } }
// Errors:   not_owner 403 · not_required 409 (the text asks for none, as
//           today) · needs_contract 409 (the owner signs first) ·
//           already_signed 409 · commerce_account_terminated 409
// Auth:     the place's live owner. Mesita staff are refused: the owner asks
//           the guarantor in their own name.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { createGuarantorLink } from "../_shared/business/guarantor.ts";
import { signerName } from "../_shared/business/payments-page.ts";
import { isUuid } from "../_shared/places/place-id.ts";

serveJson("business-guarantor-link-create", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  try {
    return await createGuarantorLink(admin, { placeId, user, name: signerName(user.raw?.user_metadata) });
  } catch (err) {
    return failWithRequestId("business-guarantor-link-create", "Couldn't make the link. Try again.", err);
  }
});
