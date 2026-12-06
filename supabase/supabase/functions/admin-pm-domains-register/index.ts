// Supabase Edge Function — admin-pm-domains-register
//
// MESITA-4384: registers mesita.ai and www.mesita.ai as payment method
// domains (Apple Pay, Google Pay) on every connected account that can
// charge, in the CURRENT payments mode (Stripe needs each domain per
// connected account and per environment), and stamps what Stripe says. The
// per-environment backfill, and the repair and check tool: safe to re-run.
// LAUNCH CHECKLIST: run it again in live when payments go live.
//
// Body: {} (every account in this mode), { place_id: uuid } (one place) or
//   { after: uuid } (every account whose place id sorts after it, to resume).
//   The body must be JSON: an unreadable one is refused, never read as "all".
// Response: { ok: true, livemode, accounts: [{ place_id, account_id,
//   apple_pay: bool, google_pay: bool, error? }], done: bool, next_after? }
//   Partial results: an account's error never stops the others. Accounts run in
//   place id order and stop at a 100 second budget; `done: false` carries
//   `next_after`, the last place id handled, to send back as `after`.
// Refusals: 401 sign_in · 403 forbidden (super-admin only) · 400 Invalid JSON ·
//   400 bad_body (place_id or after is not an id) · 500 on a database failure ·
//   503 payments not configured.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { backfillPmDomains } from "../_shared/business/pm-domains-backfill.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

serveJson("admin-pm-domains-register", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, after } = bodyRes.body;
  if (placeId !== undefined && placeId !== null && !isUuid(placeId)) {
    return json({ ok: false, code: "bad_body", field: "place_id", error: "place_id must be a Mesita place id" }, 400);
  }
  if (after !== undefined && after !== null && !isUuid(after)) {
    return json({ ok: false, code: "bad_body", field: "after", error: "after must be a Mesita place id" }, 400);
  }
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, error: "Payments are not available right now" }, 503);

  return await backfillPmDomains(ctx.admin, stripeClient(key), {
    livemode: paymentsLivemode(),
    placeId: typeof placeId === "string" ? placeId : null,
    after: typeof after === "string" ? after : null,
  });
});
