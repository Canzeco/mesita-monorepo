// One of the guest's payments, settled with Stripe first while it is still
// open, then its proof view (consumer-payment-get, MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { paymentView, readPayment, readPlaceMarks } from "./pay.ts";
import { settlePayment } from "./settle-payment.ts";
import { paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";

/** How long one read waits on Stripe for the session. */
const SETTLE_BUDGET_MS = 3000;

/** `user`'s payment `paymentId`, or 404 gone when it is not theirs. */
export async function readGuestPayment(admin: SupabaseClient, user: { id: string }, paymentId: string): Promise<Response> {
  let res = await readPayment(admin, user.id, paymentId);
  if (!res.ok) return json({ ok: false, error: res.error }, 500);
  if (!res.row) return json({ ok: false, code: "gone", error: "That payment isn't here" }, 404);

  // Still open with a card part: ask Stripe now, under a budget.
  let url: string | null | undefined;
  if (res.row.status === "open" || res.row.status === "opening") {
    const key = paymentsStripeKey();
    // Nothing writes stripe_checkout_session_id today (a bill is paid by
    // PaymentIntent), so this branch never runs. Kept on purpose, MESITA-7981:
    // it leaves with its readers and the column in the next change to the bill
    // payment table, tested as money.
    if (key && res.row.stripe_checkout_session_id && res.row.stripe_account_id) {
      const stripe = stripeClient(key);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SETTLE_BUDGET_MS);
      try {
        const outcome = await settlePayment(admin, stripe, {
          id: res.row.id,
          stripe_checkout_session_id: res.row.stripe_checkout_session_id,
          stripe_account_id: res.row.stripe_account_id,
          created_at: res.row.created_at,
          expires_at: res.row.expires_at,
        }, Date.now(), { signal: controller.signal });
        if (outcome !== "pending") {
          const again = await readPayment(admin, user.id, paymentId);
          if (again.ok && again.row) res = again;
        } else {
          // Still open: the url to resume it, read on the connected account.
          try {
            const s = await stripe("GET", `checkout/sessions/${encodeURIComponent(res.row.stripe_checkout_session_id)}`, undefined, {
              stripeAccount: res.row.stripe_account_id,
              signal: controller.signal,
            });
            url = s.status === "open" && typeof s.url === "string" ? s.url : null;
          } catch {
            url = null;
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) console.error("[consumer-payment-get] settle", JSON.stringify({ payment_id: paymentId, error: String(err) }));
      } finally {
        clearTimeout(timer);
      }
    }
  }
  if (!res.ok || !res.row) return json({ ok: false, code: "gone", error: "That payment isn't here" }, 404);
  const marks = await readPlaceMarks(admin, res.row.place_id, res.placeTier ?? null);
  const view = paymentView(res.row, res.placeName, marks);
  return json({ ok: true, ...view, ...(view.status === "open" || view.status === "opening" ? { url: url ?? null, expires_at: res.row.expires_at ?? null } : {}) });
}
