// Supabase Edge Function — business-organization-place-remove
//
// MESITA-7447. The owner (or Mesita staff for them) takes a place out of the
// organization. Every seat and open invite there ends and the place can be
// claimed again. While guests hold credit there, or money is moving, it does
// not leave: it is Closing. It sells no new credit and takes no bids, guests
// spend what they hold, and the same "close" finishes it once they did.
//
// Body: { organization_id: uuid, place_id: uuid, action: "close" | "cancel" }
// Response: { ok: true, outcome: "removed" | "closing" | "open", owed_cents,
//   currency }
//   400 bad_action (or a bad id, no code) · 403 owner_only · 404 not_found ·
//   409 changed · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { removeOrganizationPlace } from "../_shared/business/organization-place-remove.ts";

serveJson("business-organization-place-remove", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await removeOrganizationPlace(ctx, body.body) : body.response;
});
