// Supabase Edge Function — admin-organizations-list
//
// Admin › Objects › Organizations (MESITA-7447): every organization, newest
// first, with its owner, its places and how many people are on its team.
// Read-only; super-admin only.
//
// Body: {}
// Response: { ok: true, organizations: [{ id, name, owner, ownerId, email,
//   places: string[], members, createdAt }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listAllOrganizations } from "../_shared/admin/organizations-list.ts";

serveJson("admin-organizations-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listAllOrganizations(ctx.admin);
});
