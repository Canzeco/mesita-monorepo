// "Connect Stripe" (business-payment-onboarding-start, MESITA-3296; moved
// from its index.ts, MESITA-5448): the account's country, then the Connect
// account (created once per place and mode) and a Stripe-hosted onboarding link.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { type AccountRow, readAccount, snapshotFromStripe, upsertAccount } from "./payments.ts";
import { accountCreateParams, CONNECT_CONTROLLER, CONNECT_CONTROLLER_NO_DASHBOARD, type ConnectCountry, connectApiVersion, isDashboardPairRefusal } from "./payments-connect.ts";
import { paymentsLivemode, paymentsStripeKey, type ReadEnv, stripeClient, type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { errorMessage } from "../core/errors.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { countryForCurrency } from "../wallet/money.ts";

/** The country the place's account would open in: the body's, else the one
 *  its currency names (MESITA-3913), never a default. Not yet validated. */
export async function connectCountryFor(admin: SupabaseClient, placeId: string, requested: unknown): Promise<{ country: unknown } | Response> {
  // MESITA-3913: the account's country follows the place's currency (one
  // Loyalty Cards card, one currency), never a default.
  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const placeRow = placeRes.place;
  // The place's own country when it uses that currency (EUR spans twenty).
  const { data: placeCountry, error: countryErr } = await admin.rpc("place_country", { p_place_id: placeId });
  if (countryErr) return json({ ok: false, error: `place_country: ${countryErr.message}` }, 500);
  const country = requested ?? countryForCurrency(placeRow?.currency, typeof placeCountry === "string" ? placeCountry : null);
  return { country };
}

/** Creates the place's Connect account if it has none in this mode and answers an onboarding link. */
export async function startPaymentOnboarding(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser },
  input: { country: ConnectCountry; returnUrl: string },
  /** The env reader and the Stripe caller; parameters only so a test can answer them. */
  deps: { env?: ReadEnv; stripe?: StripeCall } = {},
): Promise<Response> {
  const { placeId } = ctx;
  const { country, returnUrl } = input;
  const key = paymentsStripeKey(deps.env);
  if (!key) return json({ ok: false, code: "stripe_off", error: "Stripe isn't set up on this server" }, 503);
  const stripe = deps.stripe ?? stripeClient(key);
  const livemode = paymentsLivemode(deps.env);

  try {
    let account = await readAccount(admin, placeId);
    // An account from the other universe is unreachable with this key: it is
    // replaced, and the old row's id stays in the log.
    if (account && account.livemode !== livemode) {
      console.warn(`[business-payment-onboarding-start] ${placeId}: replacing ${account.stripe_account_id} (other mode)`);
      account = null;
    }
    if (!account) {
      // Stripe's onboarding asks the business name and the email itself. The
      // Mesita sign-in is never prefilled (MESITA-6961): an email that already
      // has a Stripe login (often a Google one, which Connect refuses) locks the
      // owner out of the setup.
      const params = accountCreateParams({ placeId, country, name: null, website: null });
      const version = connectApiVersion();
      let created: Record<string, unknown>;
      try {
        created = await stripe("POST", "accounts", { ...params, controller: CONNECT_CONTROLLER }, {
          idempotencyKey: `connect:${placeId}:${livemode ? "live" : "test"}:express`,
          version,
        });
      } catch (err) {
        if (!(err instanceof StripeError) || !isDashboardPairRefusal(err.message)) throw err;
        console.warn(`[business-payment-onboarding-start] Stripe refused Express with the place paying (${version}); creating with no dashboard`);
        created = await stripe("POST", "accounts", { ...params, controller: CONNECT_CONTROLLER_NO_DASHBOARD }, {
          idempotencyKey: `connect:${placeId}:${livemode ? "live" : "test"}:none`,
        });
      }
      const row = { place_id: placeId, stripe_account_id: String(created.id), ...snapshotFromStripe(created, livemode) };
      const { data, error } = await upsertAccount(admin, row);
      if (error) return json({ ok: false, error: `place_payment_accounts: ${error.message}` }, 500);
      account = data as AccountRow;
    }

    const base = new URL(returnUrl);
    base.searchParams.set("stripe", "return");
    const refresh = new URL(returnUrl);
    refresh.searchParams.set("stripe", "refresh");
    const link = await stripe("POST", "account_links", {
      account: account.stripe_account_id,
      type: "account_onboarding",
      return_url: base.toString(),
      refresh_url: refresh.toString(),
    });
    return json({ ok: true, url: String(link.url) });
  } catch (err) {
    // Stripe's words go to the log; the owner reads one sentence.
    console.error(`[business-payment-onboarding-start] ${placeId}: ${errorMessage(err)}`);
    if (err instanceof StripeError) {
      return json({ ok: false, code: "stripe", error: "Stripe couldn't open the setup right now. Try again in a minute." }, 502);
    }
    return json({ ok: false, error: err instanceof Error ? err.message : "Failed" }, 500);
  }
}
