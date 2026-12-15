// Supabase Edge Function — admin-apify-usage-get
//
// Apify spend and run health per scraper, for the Billing page (MESITA-2852).
// Super-admin only, read-only: it lists runs Apify already billed and never
// starts one. The APIFY_KEY stays here; the console never calls Apify itself.
//
// Body: { days?: 1 | 7 | 30 | 90 }  (30 by default) · 500 when APIFY_KEY is unset.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { readApifyUsage } from "../_shared/admin/apify-usage-read.ts";

serveJson("admin-apify-usage-get", async (req) => {
  const ctx = await requireAdminRequest(req, "Only admins can read Apify usage.");
  if (ctx instanceof Response) return ctx;

  const key = Deno.env.get("APIFY_KEY")?.trim();
  if (!key) return json({ ok: false, error: "APIFY_KEY is not set on the Edge Functions" }, 500);

  const body = await readJsonOr<{ days?: unknown }>(req, {});
  const days = typeof body.days === "number" && [1, 7, 30, 90].includes(body.days) ? body.days : 30;

  return readApifyUsage(key, days);
});
