// Supabase Edge Function — cron-wallet-settle (internal)
//
// MESITA-3305 (W2b): the money ledger's backstop. pg_cron calls it every 5
// minutes (job `settle-wallet`); one tick settles a bounded batch of open
// voucher purchases and mixed payments against Stripe on their connected
// accounts (settle-cron.ts), gives up on rows Stripe will never confirm
// (needs_review), fails stale `opening` rows, sweeps the waiter's charges
// tells guests whose Pending credit turned Available (Me › Notifications,
// MESITA-3293) and logs the needs_review count. The Connect receiver is the primary
// path; the wallet read is the third.
// It also reads every payment of a Commerce debt Stripe may have news of, and
// settles the ones whose money is available (MESITA-7128, commerce-debt-sync.ts);
// it never reads the commerce_terminate flag, so money taken is finished.
// It also settles vouchers bought with no account (Quick Checkout,
// MESITA-8110) and, last, sends the emails with their link that are due: a slow
// email provider holds up no money.
// It ends no visit ticket: that is cron-bills-sweep, every minute (MESITA-5720).
//
// Body: {}  (the bounds come from app_config.money_config)
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { readAppConfig } from "../_shared/admin/write-config.ts";
import { runSettleTick, settleConfigFrom } from "../_shared/bills/settle-cron.ts";
import { runDebtTick } from "../_shared/business/commerce-debt-sync.ts";
import { sendVoucherLinkEmails } from "../_shared/wallet/voucher-link-email.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

const EMAILS_PER_TICK = 20;

serveJson("cron-wallet-settle", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const key = paymentsStripeKey();
  if (!key) return json({ ok: true, skipped: "no_stripe_key" });
  const cfgRes = await readAppConfig(admin, "money_config", "money_config_read");
  // The bounds are the owner's money config: a failed read is a failed tick
  // (logged, 500), never a tick on default settings (MESITA-6162).
  if (!cfgRes.ok) {
    console.error("[cron-wallet-settle] money_config read failed; tick skipped");
    return cfgRes.response;
  }
  const cfg = settleConfigFrom((cfgRes.row as { money_config?: unknown } | null)?.money_config);

  const deps = { admin, stripe: stripeClient(key), livemode: paymentsLivemode(), now: () => Date.now() };
  const report = await runSettleTick(deps, cfg);
  const commerce_debt = await runDebtTick(deps).catch((err) => {
    console.error("[cron-wallet-settle] commerce_debt", errorMessage(err));
    return null;
  });
  const voucher_emails = await sendVoucherLinkEmails(admin, { limit: EMAILS_PER_TICK }).catch((err) => {
    console.error("[cron-wallet-settle] voucher_emails", errorMessage(err));
    return null;
  });
  console.log("[cron-wallet-settle]", JSON.stringify({ ...report, commerce_debt, voucher_emails }));
  return json({ ok: true, ...report, commerce_debt, voucher_emails });
});
