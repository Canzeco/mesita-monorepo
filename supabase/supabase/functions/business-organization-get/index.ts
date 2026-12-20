// Supabase Edge Function — business-organization-get
//
// MESITA-7443, MESITA-7469. The Organization page: its name, places and team
// (one row per person over all its places). Without an id it is the caller's
// own organization, made now if they had none.
//
// Body: { organization_id?: uuid }
// Response: { ok: true, organization: { id, name, logo }, role,
//   places: [{ place_id, name, photo, sells, closing: { since, owed_cents,
//   currency } | null, move: { email, offered_at, opens_at, ends_at } | null,
//   credit: { owed_cents, currency, blocked } | null }],
//   members: [{ consumer_id, name, email, role, places, everywhere, me }],
//   invites: [{ email, role, created_at, places }],
//   requests: [{ id, email, method, place_id, place, created_at }],
//   offers: [{ place_id, name, photo, from, offered_at, opens_at, ends_at,
//   owed_cents, currency }] }
//   (`invites` and `requests` are [], `sells` false and `move` and `credit`
//   null unless the caller manages it: its owner or Mesita staff. `offers` are
//   the places other people offered the caller, told only on their own
//   organization. `credit` and an offer's `owed_cents` are what guests hold at
//   the place now (MESITA-7477), null when not known; `blocked` says the place
//   cannot be offered; `opens_at` is when an offer can be accepted, `ends_at`
//   when it ends)
//   400 organization_id not a uuid · 404 not_found (none, or the caller holds
//   no seat on any of its places) · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage } from "../_shared/business/place-access.ts";
import { ensureConsumer } from "../_shared/business/business-request.ts";
import { ensureOrganization, organizationPage, organizationPlaceIds, organizationRole, readOrganization } from "../_shared/business/organizations.ts";

serveJson("business-organization-get", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const id = bodyRes.body.organization_id;
  if (id != null && !isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);

  try {
    let own: string | null = null;
    if (!isUuid(id)) {
      const consumer = await ensureConsumer(admin, user);
      if (!consumer.ok) return json({ ok: false, error: consumer.error, code: consumer.code ?? null }, consumer.status);
      own = await ensureOrganization(admin, user.id);
    }
    const organizationId = isUuid(id) ? id : own;
    if (!organizationId) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    const [organization, placeIds] = await Promise.all([readOrganization(admin, organizationId), organizationPlaceIds(admin, organizationId)]);
    const role = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !role) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    const page = await organizationPage(admin, organization, placeIds, user.id, canManage(role), user.emailLower);
    return json({ ok: true, organization: { id: organization.id, name: organization.name, logo: organization.logo }, role, ...page });
  } catch (err) {
    return failWithRequestId("business-organization-get", "Couldn't read your organization. Try again.", err, { step: "read" });
  }
});
