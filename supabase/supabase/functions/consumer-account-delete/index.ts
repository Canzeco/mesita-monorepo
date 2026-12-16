// Supabase Edge Function — consumer-account-delete
//
// Authenticated. Closes the caller's own consumer account. Tickets are NEVER
// wiped here (Atlas §C / MESITA-1250): reservation rows stay, ON DELETE
// RESTRICT (MESITA-6169) refuses a delete that would take them. Mesita One is cancelled at Stripe before anything
// closes (MESITA-5976); a cancel that fails refuses the close. THE blessed door is
// `_shared/consumers/delete-history-free.ts` — history → `consumers.deleted_at` + auth
// tombstone (phone/email freed for a new uid); every Premier subscription the
// guest pays stops renewing first (MESITA-6463: the paid year runs to its end,
// the place keeps its tier until then), refused like Mesita One's cancel, and
// the Stripe customer that bills such a subscription is kept until it ends
// (MESITA-6477; cron-premier-sync deletes it then); history-free → delete auth
// (consumers cascades). Self-contained: verifies the JWT, then writes via
// the service role. Does NOT call any other Edge Function.
//
// Body: {} or { confirm_unpaid_refund: true }. A guest Mesita still has to pay
// for locked credit (MESITA-7124) is answered unpaid_refund 409 { refunds, refund_ids }
// until the body confirms it.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { deleteConsumerAccount } from "../_shared/consumers/delete-history-free.ts";
import { endGuestPlan } from "../_shared/consumers/guest-plan.ts";
import { subscriptionEventStore } from "../_shared/premier/premier-subscriptions.ts";
import { turnOffPayerRenewals } from "../_shared/premier/subscription-events.ts";
import { readLockedCredit } from "../_shared/wallet/locked-credit.ts";
import { paymentsLivemode, secretKeyFor, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { closeGuard, isSuperAdmin, managesPlace, unpaidRefundWarning } from "./guard.ts";

serveJson("consumer-account-delete", async (req) => {
  // Account close is self-only: the JWT identifies which row to tombstone or
  // hard-delete. The body only says the guest read a warning.
  const ctx = await requireConsumerRequest(req, { suspendedOk: true });
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  const userId = user.id;

  // MESITA-3777: a place owner or an admin keeps their account; refused
  // before anything touches Stripe or the tombstone.
  const guard = await closeGuard({
    managesPlace: () => managesPlace(admin, userId),
    isSuperAdmin: () => isSuperAdmin(admin, userId, user.emailLower),
  });
  if (!guard.ok) return json(guard.body, guard.status);

  // MESITA-7124: a guest Mesita still has to pay is warned once, with the
  // amounts; closing anyway is theirs to choose.
  const body = await readJsonOr<Record<string, unknown>>(req, {});
  if (body.confirm_unpaid_refund !== true) {
    try {
      const locked = await readLockedCredit(admin, userId, paymentsLivemode());
      if (locked.length > 0) return json(unpaidRefundWarning(locked), 409);
    } catch (err) {
      return failWithRequestId("consumer-account-delete", "Couldn't close your account. Try again.", err);
    }
  }

  const stripeFor = (livemode: boolean) => {
    const key = secretKeyFor(livemode);
    return key ? stripeClient(key) : null;
  };
  const closed = await deleteConsumerAccount(admin, userId, {
    endPlan: async () => {
      const premier = await turnOffPayerRenewals(subscriptionEventStore(admin), stripeFor, userId);
      if (!premier.ok) return premier;
      return await endGuestPlan(admin, userId, stripeFor);
    },
    stripeFor,
  });
  if (!closed.ok) {
    if ((closed.status ?? 500) === 500) {
      return failWithRequestId("consumer-account-delete", "Couldn't close your account. Try again.", closed.error, closed.code ? { code: closed.code } : {});
    }
    return json({ ok: false, error: closed.error, ...(closed.code ? { code: closed.code } : {}) }, closed.status);
  }

  return json({
    ok: true,
    id: userId,
    mode: closed.mode,
  });
});
