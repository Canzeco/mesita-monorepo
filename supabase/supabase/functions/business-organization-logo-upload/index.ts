// Supabase Edge Function — business-organization-logo-upload
//
// MESITA-7537. An organization's logo: one image in, saved at once. Its owner
// or Mesita staff. business-organization-set with `logo: null` removes it.
//
// Body: multipart/form-data { organization_id: uuid, file: JPG | PNG | WEBP, up to Edition's largest photo }
// Response: { ok: true, logo }
//   400 not multipart, bad organization_id, no file, `not_a_photo` or
//   `photo_too_large` (413 when the declared body is already too big) · 403
//   owner_only · 404 not_found · 422 `photo_refused` · 503
//   `photo_check_unavailable` · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { photoTooLarge } from "../_shared/places/business-photo-store.ts";
import { loadEditionConfig } from "../_shared/edition/edition-config.ts";
import { saveOrganizationLogo } from "../_shared/business/organization-logo.ts";

const FORM_OVERHEAD_BYTES = 64 * 1024;

serveJson("business-organization-logo-upload", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;

  // Refuse an oversized body before it is read.
  const config = await loadEditionConfig(ctx.admin);
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > config.max_photo_mb * 1024 * 1024 + FORM_OVERHEAD_BYTES) {
    return photoTooLarge(config.max_photo_mb, 413);
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ ok: false, error: "send multipart/form-data with organization_id and file" }, 400);
  }
  const id = form.get("organization_id");
  if (!isUuid(id)) return json({ ok: false, error: "organization_id must be a uuid" }, 400);
  const file = form.get("file");
  if (!(file instanceof File)) return json({ ok: false, error: "file is required" }, 400);
  return await saveOrganizationLogo(ctx, id, file, { config });
});
