// Supabase Edge Function — admin-web-retry-settle
//
// MESITA-5413: Admin › Money issues "Retry settle". Runs the settle cron's own
// one-row path (settle-cron.ts settleRow) on one purchase or payment, now,
// instead of waiting for the next 5-minute tick: it asks Stripe and credits,
// settles, expires or fails the row exactly as the cron would.
//
// Which rows (money-issues.ts retryDecision): opening/open as they are; a
// needs_review row only when the cron gave up on it (never paid, nothing
// uncovered) — that row is first reopened with a status compare-and-swap,
// with its tries reset. Anything else answers 409 status_not_retryable.
//
// Running it while the cron also runs is safe: the credit and settle RPCs lock
// the row and are idempotent (a second settle answers already_paid).
//
// Body: { kind: "purchase" | "payment", id: uuid }
// Response: { ok: true, outcome }  (settleRow's RowOutcome)
// Errors: 400 bad_request · 404 gone · 409 status_not_retryable (+status),
//         not_configured (other Stripe mode) · 503 not_configured (no key)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { retrySettle } from "../_shared/admin/retry-settle.ts";

serveJson("admin-web-retry-settle", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { kind, id } = bodyRes.body;
  if ((kind !== "purchase" && kind !== "payment") || !isUuid(id)) {
    return json({ ok: false, code: "bad_request", error: "kind must be purchase or payment, and id an id" }, 400);
  }
  return await retrySettle({ admin: ctx.admin, userId: ctx.user.id }, { kind, id });
});
