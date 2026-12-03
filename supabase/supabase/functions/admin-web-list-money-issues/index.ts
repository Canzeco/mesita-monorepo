// Supabase Edge Function — admin-web-list-money-issues
//
// MESITA-5413: Admin › Money issues. Lists, in the current Stripe mode:
//   - purchases and payments in needs_review, stuck in opening/open for more
//     than 30 minutes, or failed with a Stripe PaymentIntent in the last 30
//     days (money may have moved) unless the guest cancelled it, minus the
//     ones already Marked resolved;
//   - the nightly reconcile's findings: open first, then cleared in the last
//     7 days; a finding is never shown cleared by a check that failed;
//   - each check's latest run, so a check that failed to run shows at the top.
// super_admins only. Read-only.
//
// Body: none (POST {}).
// Response: { ok, livemode, purchases, payments, findings, checks }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listMoneyIssues } from "../_shared/admin/money-issues-list.ts";

serveJson("admin-web-list-money-issues", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listMoneyIssues(ctx.admin);
});
