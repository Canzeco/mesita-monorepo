// Admin › Money issues "Retry settle" (MESITA-5413), served by
// admin-settle-retry (moved out of its index.ts, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { readAppConfig } from "./write-config.ts";
import { type BatchRow, settleConfigFrom, settleRow } from "../bills/settle-cron.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { retryDecision } from "./money-issues.ts";
import { reopenPurchaseForRetry } from "../wallet/purchases.ts";
import { reopenPaymentForRetry } from "../bills/pay.ts";

export async function retrySettle(
  ctx: { admin: SupabaseClient; userId: string },
  input: { kind: "purchase" | "payment"; id: string },
): Promise<Response> {
  const { admin } = ctx;
  const { kind, id } = input;
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "not_configured", error: "Stripe is not configured" }, 503);
  const livemode = paymentsLivemode();

  const table = kind === "purchase" ? "wallet_purchases" : "wallet_payments";
  const cols = kind === "purchase"
    ? "id, consumer_id, place_id, stripe_checkout_session_id, stripe_account_id, created_at, settle_tries, status, voucher, livemode, paid_at, uncovered_cents"
    : "id, consumer_id, place_id, stripe_checkout_session_id, stripe_payment_intent_id, bill_id, stripe_account_id, created_at, expires_at, settle_tries, status, livemode, paid_at, uncovered_cents";
  const { data, error } = await admin.from(table).select(cols).eq("id", id).maybeSingle();
  if (error) return json({ ok: false, error: `${table}: ${error.message}` }, 500);
  if (!data) return json({ ok: false, code: "gone", error: "No such row" }, 404);
  const row = data as unknown as Record<string, unknown>;
  if (row.livemode !== livemode) {
    return json({ ok: false, code: "not_configured", error: "That row belongs to the other Stripe mode" }, 409);
  }
  // A bill's hold row (a payment that belongs to a bill and has no Stripe
  // session or intent) holds credit, not a charge: there is nothing for Stripe
  // to settle, and settleRow would release it as failed/no_session. Refuse
  // before anything is reopened or released.
  if (kind === "payment" && row.bill_id && !row.stripe_checkout_session_id && !row.stripe_payment_intent_id) {
    return json({ ok: false, code: "nothing_to_settle", error: "This is a bill's hold: it has no Stripe payment to settle. Retry settle can't release it." }, 409);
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
    console.log("money_issue_retry_settle", JSON.stringify({ kind, id, reopened: decision.reopen, outcome, by: ctx.userId }));
    return json({ ok: true, outcome });
  } catch (e) {
    console.error("[admin-settle-retry]", JSON.stringify({ kind, id, error: errorMessage(e) }));
    return json({ ok: false, code: "stripe_error", error: `Stripe didn't answer: ${errorMessage(e)}. Try again.` }, 502);
  }
}
