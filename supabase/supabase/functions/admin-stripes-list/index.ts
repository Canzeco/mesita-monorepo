// Supabase Edge Function — admin-stripes-list
//
// Admin › Objects › Stripes (MESITA-7756): every place's Stripe account in the
// payments mode now set, one row each, the ones that need someone first, with
// its place, its state as Stripe last reported it, how many things Stripe asks
// for, and where the place's newest Commerce account stands. Read-only;
// super-admin only.
//
// Body: {}
// Response: { ok: true, test_mode: boolean, stripes: StripeRow[] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listStripes } from "../_shared/admin/stripes-list.ts";

serveJson("admin-stripes-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listStripes(ctx.admin);
});
