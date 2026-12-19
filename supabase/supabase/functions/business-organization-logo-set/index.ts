// Supabase Edge Function — business-organization-logo-set
//
// MESITA-7447. The organization's logo: the picture its team sees in the
// console. Guests never do. It is saved at once, unlike a place's photo, and
// passes the same checks first (size, a real image, OpenAI's moderation).
//
// Body: multipart/form-data { organization_id: uuid, file?: JPG | PNG | WEBP }
//   No file takes the logo away.
// Response: { ok: true, logo_url }
//   400 not multipart, a bad id, not_a_photo or photo_too_large (413 before it
//   is read) · 403 owner_only · 404 not_found · 422 photo_refused · 503
//   photo_check_unavailable · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { canManage, ownerOnly } from "../_shared/business/place-access.ts";
import { organizationPlaceIds, organizationRole, readOrganization } from "../_shared/business/organizations.ts";
import { setOrganizationLogo } from "../_shared/business/organization-logo.ts";
import { photoTooLarge } from "../_shared/places/business-photo-store.ts";
import { loadEditionConfig } from "../_shared/edition/edition-config.ts";

const FORM_OVERHEAD_BYTES = 64 * 1024;

serveJson("business-organization-logo-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, env } = ctx;

  const config = await loadEditionConfig(admin);
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > config.max_photo_mb * 1024 * 1024 + FORM_OVERHEAD_BYTES) {
    return photoTooLarge(config.max_photo_mb, 413);
  }
  const form = await req.formData().catch(() => null);
  const id = form?.get("organization_id");
  if (!form || !isUuid(id)) return json({ ok: false, error: "send multipart/form-data with organization_id" }, 400);

  try {
    const [organization, placeIds] = await Promise.all([readOrganization(admin, id), organizationPlaceIds(admin, id)]);
    const role = organization ? await organizationRole(admin, user, organization, placeIds) : null;
    if (!organization || !role) return json({ ok: false, code: "not_found", error: "Organization not found" }, 404);
    if (!canManage(role)) return ownerOnly("Only the organization's owner can do this");
    const file = form.get("file");
    return await setOrganizationLogo({ admin, supabaseUrl: env.url, userId: user.id, config }, organization, file instanceof File ? file : null);
  } catch (err) {
    return failWithRequestId("business-organization-logo-set", "The logo wasn't saved. Try again.", err, { step: "save" });
  }
});
