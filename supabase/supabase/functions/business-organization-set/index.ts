// Supabase Edge Function — business-organization-set
//
// MESITA-7443, MESITA-7469. Renames an organization. Nothing else is set here:
// a person's one organization is made by itself (organization_ensure), every
// place they own is in it by a trigger, and it is never deleted.
//
// Body: { organization_id: uuid, name: string (1 to 80 characters) }
// Response: { ok: true, organization_id }
//   400 bad_name (or a bad id, no code) · 403 owner_only (a member, not the
//   owner) · 404 not_found · 500 with a request_id
//
// Its owner renames it, and Mesita staff may rename any.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { saveOrganization } from "../_shared/business/organization-save.ts";

serveJson("business-organization-set", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  return body.ok ? await saveOrganization(ctx, body.body) : body.response;
});
