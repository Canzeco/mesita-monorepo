// Supabase Edge Function — business-organization-set
//
// MESITA-7443. Names an organization, renames it, or puts the caller's own
// places in it, with the team the owner confirmed on the screen. One
// transaction (organization_save): if a person joined or left a team since the
// screen was read, nothing is written and the answer is `changed`.
//
// Body: { organization_id?: uuid (none: a new one), name: string,
//   place_ids?: uuid[] (the caller owns each; none is in an organization),
//   people?: [{ consumer_id: uuid, role: "editor" | "viewer" | null }] }
//   `people` names everyone but the owner who holds a seat on any of the
//   places; null removes the person from all of them.
//   or { organization_id, delete: true }: its owner deletes one with no places.
// Response: { ok: true, organization_id } (a delete: { ok: true })
//   400 bad_name | bad_people (or a bad id, no code) · 403 owner_only (a
//   member, not the owner) · 404 not_found · 409 changed | not_yours | taken |
//   too_many | has_places (a delete) · 500 with a request_id
//
// Mesita staff may rename any organization; only its owner adds places.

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
