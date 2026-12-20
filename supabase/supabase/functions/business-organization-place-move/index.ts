// Supabase Edge Function — business-organization-place-move
//
// MESITA-7469. An owner moves one place to another person. The person is
// named by the email they sign in with, and nothing changes until they
// accept. Then the place is theirs, in their own organization: everyone who
// had a seat there loses it, open invites and requests end, and the place
// stops selling credit until the new owner confirms its Stripe account and
// signs (the triggers of MESITA-7108). Guests keep spending what they hold.
//
// Body: { place_id: uuid, action, email?: string }
//   "offer"   the place's owner, to `email`. Replaces an earlier offer; ends
//             by itself after 30 days. One email.
//   "cancel"  the owner.
//   "accept" | "decline"  the person it was offered to, signed in with that
//             email.
// Response: { ok: true }
//   400 bad_action | bad_email | yourself (or a bad id, no code) · 404
//   not_found (no such place, or not its owner) · 409 closing (the place is
//   being taken out) | no_offer · 500 with a request_id
//
// Mesita staff move a place at once with business-owner-transfer.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { moveOrganizationPlace } from "../_shared/business/organization-place-move.ts";

serveJson("business-organization-place-move", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await moveOrganizationPlace(ctx, body.body) : body.response;
});
