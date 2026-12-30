// Supabase Edge Function — admin-commerces-list
//
// Admin › Objects › Partner Accounts (MESITA-7368, MESITA-8171): one row per
// place with a Partner account, a Stripe account in the payments mode now set,
// or both, the ones that need someone first: the state of its newest account,
// the accounts before it, and what Stripe last reported. Read-only;
// super-admin only.
//
// Body: {}
// Response: { ok: true, test_mode: boolean, partners: PartnerRow[],
//   commerces: CommerceRow[] }; `commerces` is the page's answer until
//   MESITA-8171, one row per account.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listCommerces } from "../_shared/admin/commerces-list.ts";

serveJson("admin-commerces-list", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listCommerces(ctx.admin);
});
