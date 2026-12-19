// Supabase Edge Function — business-organization-handover
//
// MESITA-7447. A whole organization changes owner, every place at once, and
// only when the new owner accepts. The old owner stays as an editor. A place
// that sells credit stops selling until the new owner confirms its Stripe
// account and signs (the triggers of MESITA-7108); guests keep spending.
//
// Body: { organization_id: uuid, action, consumer_id?: uuid }
//   "offer"   the owner, to consumer_id, someone on the team. Replaces an
//             earlier offer; ends by itself after 30 days. One email.
//   "cancel"  the owner.
//   "accept" | "decline"  the member it was offered to.
//   "assign"  Mesita staff, to consumer_id at once: the owner can't be reached.
// Response: { ok: true }
//   400 bad_action (or a bad id, no code) · 403 owner_only | staff_only · 404
//   not_found · 409 not_member | no_offer | changed · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { handOverOrganization } from "../_shared/business/organization-handover.ts";

serveJson("business-organization-handover", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await handOverOrganization(ctx, body.body) : body.response;
});
