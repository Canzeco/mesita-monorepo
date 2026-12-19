// Supabase Edge Function — business-organization-get
//
// MESITA-7443. With an id, the Organization page: its name, places and team
// (one row per person over all its places). Without one, what the naming step
// asks: the caller's places in no organization, the organizations they own and
// everyone who holds a seat on any of those places.
//
// Body: { organization_id?: uuid }
// Response, with an id: { ok: true, organization: { id, name, logo_url }, role,
//   places: [{ place_id, name, photo, sells, closing: { since, owed_cents,
//   currency } | null }],
//   members: [{ consumer_id, name, email, role, places, everywhere, me }],
//   invites: [{ email, role, created_at, places }],
//   requests: [{ id, email, method, place_id, place, created_at }],
//   handover: { consumer_id, offered_at, to_me } | null }
//   (`invites` and `requests` are [] and `sells` false unless the caller
//   manages it: its owner or Mesita staff; `handover` is also told to the
//   member it was offered to)
// Response, without: { ok: true, places, organizations: [{ id, name,
//   place_ids }], people: [{ consumer_id, name, email }],
//   seats: [{ consumer_id, place_id, role }] }
//   400 organization_id not a uuid · 404 not_found (none, or the caller holds
//   no seat on any of its places) · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage } from "../_shared/business/place-access.ts";
import { organizationPage, organizationPlaceIds, organizationRole, organizationSetup, readOrganization } from "../_shared/business/organizations.ts";

serveJson("business-organization-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const id = bodyRes.body.organization_id;
  if (id != null && !isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);

  try {
    if (!isUuid(id)) return json({ ok: true, ...(await organizationSetup(admin, user.id)) });
    const [organization, placeIds] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const role = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !role) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    const page = await organizationPage(admin, organization, placeIds, user.id, canManage(role));
    return json({ ok: true, organization: { id: organization.id, name: organization.name, logo_url: organization.logo_url }, role, ...page });
  } catch (err) {
    return failWithRequestId("business-organization-get", "Couldn't read your organization. Try again.", err, { step: "read" });
  }
});
