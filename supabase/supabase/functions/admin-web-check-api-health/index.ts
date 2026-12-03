// Supabase Edge Function — admin-web-check-api-health
//
// Isolated liveness/quota probes for every third-party API Mesita depends on.
// Powers the admin console's Testing → Billing Test page: one card per
// provider, each answering three questions independently of the others —
//
//   1. Is the key even configured in this project's EF secrets?
//   2. Does the provider accept it right now (auth still valid, not suspended)?
//   3. What does the provider say about the remaining balance / quota?
//
// The point is ISOLATION. A single enrichment run touches Firecrawl, Perplexity
// and Google Places at once, so when it degrades you cannot tell which vendor
// went dark — every failure looks the same from the pipeline's side, and the
// Firecrawl leg in particular fails SOFT (returns [] on any non-2xx), so a dead
// key is indistinguishable from "no results". Probing one vendor at a time is
// the only way to attribute the failure.
//
// Spend: most probes hit an account/metadata endpoint that vendors do not bill
// for. Perplexity and Google Places expose no such endpoint and must spend a
// token / a request unit to prove the key works. They used to be gated behind
// their own buttons so a sweep stayed free; that gate is gone — a few cents is
// nothing against an unattributed outage, and one button now runs the lot.
//
// Local:  supabase functions serve admin-web-check-api-health
// Deploy: supabase functions deploy admin-web-check-api-health

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { checkApiHealth } from "../_shared/admin/api-health.ts";

serveJson("admin-web-check-api-health", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ providers?: unknown }>(req, {});
  const requested = Array.isArray(body.providers)
    ? body.providers.filter((p): p is string => typeof p === "string")
    : null;

  return checkApiHealth(admin, requested);
});
