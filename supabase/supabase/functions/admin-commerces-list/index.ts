// Supabase Edge Function — admin-commerces-list
//
// Admin › Objects › Commerces (MESITA-7368): every Commerce account, one row
// each, newest opening first, with its place, number, state, dates, what it
// owes and, on a place's newest account, the place's Stripe account in the
// payments mode now set. Read-only; super-admin only.
//
// Body: {}
// Response: { ok: true, test_mode: boolean, commerces: CommerceRow[] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listCommerces } from "../_shared/admin/commerces-list.ts";

serveJson("admin-commerces-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listCommerces(ctx.admin);
});
