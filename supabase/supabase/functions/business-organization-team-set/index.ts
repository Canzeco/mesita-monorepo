// Supabase Edge Function — business-organization-team-set
//
// MESITA-7443. The owner (or Mesita staff) changes the one team of an
// organization; every change reaches every place it holds. This is the only
// door that changes a team: none changes one place's (MESITA-7536).
//
// Body: { organization_id: uuid, action, … }
//   "role"    consumer_id, role: "editor" | "viewer". Also gives the person
//             the places they did not have yet.
//   "remove"  consumer_id. Off every place.
//   "invite"  email, role, resend?: true. One invite per place, one email.
//   "cancel"  email. Every open invite to it.
//   "accept"  request_id, role. Someone who asked to join, let into every place.
//   "decline" request_id. They can ask again after 30 days.
//   "leave"   the caller's own seat, off every place. For an editor or a viewer.
// Response: { ok: true } · invite adds `emailed`: "sent" | "skipped" | "failed"
//   400 bad_action | bad_role | bad_email | self | no_places (or a bad id, no
//   code) · 403 owner_only · 404 not_found (no such organization or person, or
//   no access) · 409 cannot_change_owner | changed | already_member |
//   already_invited · 500 with a request_id
//
// The owner never changes here: an organization is never handed over. A place
// moves to another person with business-organization-place-move.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { changeOrganizationTeam } from "../_shared/business/organization-team.ts";

serveJson("business-organization-team-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await changeOrganizationTeam(ctx, body.body) : body.response;
});
