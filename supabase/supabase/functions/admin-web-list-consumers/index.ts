// Supabase Edge Function — admin-web-list-consumers
//
// Admin › Manage › Consumers (MESITA-5386): every guest account (closed ones
// left out), newest first, with email, phone and how many places each
// manages. Read-only; super-admin only. VIP left (MESITA-5455).
//
// Body: {}
// Response: { ok: true, consumers: ConsumerRow[] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { listConsumers } from "../_shared/admin/people-list.ts";

serveJson("admin-web-list-consumers", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await listConsumers(ctx.admin);
});
