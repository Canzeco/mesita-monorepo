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
import { readAppConfig } from "../_shared/admin/write-config.ts";
import { type BatchRow, settleConfigFrom, settleRow } from "../_shared/bills/settle-cron.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { retryDecision } from "../_shared/admin/money-issues.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { reopenPurchaseForRetry } from "../_shared/wallet/purchases.ts";
import { reopenPaymentForRetry } from "../_shared/bills/pay.ts";

serveJson("admin-web-retry-settle", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { kind, id } = bodyRes.body;
  if ((kind !== "purchase" && kind !== "payment") || !isUuid(id)) {
    return json({ ok: false, code: "bad_request", error: "kind must be purchase or payment, and id an id" }, 400);
  }
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "not_configured", error: "Stripe is not configured" }, 503);
  const livemode = paymentsLivemode();

  const table = kind === "purchase" ? "wallet_purchases" : "wallet_payments";
  const cols = kind === "purchase"
    ? "id, consumer_id, place_id, stripe_checkout_session_id, stripe_account_id, created_at, settle_tries, status, voucher, livemode, paid_at, uncovered_cents"
    : "id, consumer_id, place_id, stripe_checkout_session_id, stripe_account_id, created_at, expires_at, settle_tries, status, livemode, paid_at, uncovered_cents";
  const { data, error } = await admin.from(table).select(cols).eq("id", id).maybeSingle();
  if (error) return json({ ok: false, error: `${table}: ${error.message}` }, 500);
  if (!data) return json({ ok: false, code: "gone", error: "No such row" }, 404);
  const row = data as unknown as Record<string, unknown>;
  if (row.livemode !== livemode) {
    return json({ ok: false, code: "not_configured", error: "That row belongs to the other Stripe mode" }, 409);
  }
  const decision = retryDecision({ status: String(row.status), paid_at: (row.paid_at as string | null) ?? null, uncovered_cents: (row.uncovered_cents as number | null) ?? 0 });
  if (!decision.ok) {
    return json({ ok: false, code: decision.code, status: decision.status, error: `Retry settle can't run on a ${decision.status} row. Use Refund or Mark resolved.` }, 409);
  }
  if (decision.reopen) {
    const { data: reopened, error: rErr } = kind === "purchase"
      ? await reopenPurchaseForRetry(admin, id)
      : await reopenPaymentForRetry(admin, id);
    if (rErr) return json({ ok: false, error: `${table}_reopen: ${rErr.message}` }, 500);
    if (!reopened) return json({ ok: false, code: "status_not_retryable", status: "changed", error: "The row changed while you looked at it. Reload." }, 409);
    row.status = "open";
    row.settle_tries = 0;
  }

  const batch: BatchRow = {
    kind,
    id: String(row.id),
    consumer_id: (row.consumer_id as string | null) ?? null,
    place_id: String(row.place_id),
    stripe_checkout_session_id: (row.stripe_checkout_session_id as string | null) ?? null,
    stripe_account_id: (row.stripe_account_id as string | null) ?? null,
    created_at: String(row.created_at),
    expires_at: (row.expires_at as string | null) ?? null,
    settle_tries: Number(row.settle_tries ?? 0),
    status: String(row.status),
    voucher: (row.voucher as string | null) ?? null,
    livemode,
  };
  try {
    const cfgRes = await readAppConfig(admin, "money_config", "money_config_read");
    const cfg = settleConfigFrom(cfgRes.ok ? (cfgRes.row as { money_config?: unknown } | null)?.money_config : null);
    const outcome = await settleRow({ admin, stripe: stripeClient(key), livemode, now: () => Date.now() }, cfg, batch);
    console.log("money_issue_retry_settle", JSON.stringify({ kind, id, reopened: decision.reopen, outcome, by: ctx.user.id }));
    return json({ ok: true, outcome });
  } catch (e) {
    console.error("[admin-web-retry-settle]", JSON.stringify({ kind, id, error: errorMessage(e) }));
    return json({ ok: false, code: "stripe_error", error: `Stripe didn't answer: ${errorMessage(e)}. Try again.` }, 502);
  }
});
