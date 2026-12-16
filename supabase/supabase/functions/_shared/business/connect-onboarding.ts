// "Connect Stripe" (business-payment-onboarding-start, MESITA-3296; moved
// from its index.ts, MESITA-5448): the account's country, then the Connect
// account (created once per place and mode) and a Stripe-hosted onboarding link.
// MESITA-7108: `replace` sets up another account beside the current one
// (payments-other-accounts.ts), and a new owner confirms the connected one.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { canManage, ownerOnly, type PlaceRole } from "./place-access.ts";
import { archivePendingAccount, countOtherAccounts, type OtherAccountRow, readPendingAccount, storePendingAccount } from "./payments-other-accounts.ts";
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

/** A new owner has neither kept nor replaced the former owner's account. */
export const CONFIRM_STRIPE = {
  ok: false,
  code: "confirm_stripe",
  error: "This place has a new owner. Keep the connected Stripe account or connect yours in Commerce.",
} as const;

/** "Keep this account" (business-payment-account-confirm): the current owner
 *  takes the connected account as theirs; card sales resume if Stripe charges. */
export async function confirmPaymentAccount(admin: SupabaseClient, ctx: { placeId: string; user: AuthedUser; role: PlaceRole }): Promise<Response> {
  if (!canManage(ctx.role)) return ownerOnly();
  const { data, error } = await admin.rpc("place_payment_account_confirm", { p_place_id: ctx.placeId, p_by: ctx.user.id, p_staff: ctx.role === "superadmin" });
  if (error) return json({ ok: false, error: `place_payment_account_confirm: ${error.message}` }, 500);
  const answer = data as { ok: boolean; code?: string };
  if (!answer.ok) return answer.code === "owner_only" ? ownerOnly() : json({ ok: false, code: "no_account", error: "Connect Stripe first" }, 409);
  console.log("[business-payment-account-confirm]", JSON.stringify({ place_id: ctx.placeId, user_id: ctx.user.id, role: ctx.role }));
  return json({ ok: true });
}

/** Creates one Connect account at Stripe: Express with the place paying, else no dashboard. */
async function createAccount(stripe: StripeCall, placeId: string, country: ConnectCountry, keyBase: string): Promise<Record<string, unknown>> {
  // Stripe's onboarding asks the business name and the email itself. The
  // Mesita sign-in is never prefilled (MESITA-6961): an email that already
  // has a Stripe login (often a Google one, which Connect refuses) locks the
  // owner out of the setup.
  const params = accountCreateParams({ placeId, country, name: null, website: null });
  const version = connectApiVersion();
  try {
    return await stripe("POST", "accounts", { ...params, controller: CONNECT_CONTROLLER }, { idempotencyKey: `${keyBase}:express`, version });
  } catch (err) {
    if (!(err instanceof StripeError) || !isDashboardPairRefusal(err.message)) throw err;
    console.warn(`[business-payment-onboarding-start] Stripe refused Express with the place paying (${version}); creating with no dashboard`);
    return await stripe("POST", "accounts", { ...params, controller: CONNECT_CONTROLLER_NO_DASHBOARD }, { idempotencyKey: `${keyBase}:none` });
  }
}

/** The account being set up beside the current one: the pending one when it is
 *  this owner's, else a new one. Its idempotency key counts the place's other
 *  accounts, so two taps ask for one account and the next change for another. */
async function pendingAccountFor(
  admin: SupabaseClient,
  stripe: StripeCall,
  ctx: { placeId: string; user: AuthedUser; role?: PlaceRole },
  country: ConnectCountry,
  livemode: boolean,
): Promise<OtherAccountRow> {
  const { placeId, user } = ctx;
  let ownerId: string | null = user.id;
  if (ctx.role === "superadmin") {
    const { data, error } = await admin.from("place_members").select("consumer_id")
      .eq("place_id", placeId).eq("role", "owner").is("revoked_at", null).maybeSingle();
    if (error) throw new Error(`place_members: ${error.message}`);
    ownerId = (data as { consumer_id: string } | null)?.consumer_id ?? null;
  }
  const pending = await readPendingAccount(admin, placeId);
  if (pending && pending.livemode === livemode && pending.owner_id === ownerId) return pending;
  if (pending) await archivePendingAccount(admin, pending, user.id);
  const n = await countOtherAccounts(admin, placeId);
  const created = await createAccount(stripe, placeId, country, `connect:${placeId}:${livemode ? "live" : "test"}:other-${n}`);
  return await storePendingAccount(admin, {
    stripe_account_id: String(created.id),
    place_id: placeId,
    livemode,
    owner_id: ownerId,
    connected_by: user.id,
    account_country: snapshotFromStripe(created, livemode).account_country,
  });
}

/** Creates the place's Connect account if it has none in this mode and answers
 *  an onboarding link; with `replace`, the link is another account's. */
export async function startPaymentOnboarding(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; role?: PlaceRole },
  input: { country: ConnectCountry; returnUrl: string; replace?: boolean },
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
    let setup: string | null = null;
    // An account from the other universe is unreachable with this key: it is
    // replaced, and the old row's id stays in the log.
    if (account && account.livemode !== livemode) {
      console.warn(`[business-payment-onboarding-start] ${placeId}: replacing ${account.stripe_account_id} (other mode)`);
      account = null;
    }
    if (!account) {
      const created = await createAccount(stripe, placeId, country, `connect:${placeId}:${livemode ? "live" : "test"}`);
      const row = {
        place_id: placeId,
        stripe_account_id: String(created.id),
        ...snapshotFromStripe(created, livemode),
        // MESITA-7108: whose account it is; staff connect it for the owner the
        // database reads. The account it replaces (other mode) is archived.
        owner_id: ctx.role === "owner" ? ctx.user.id : null,
        connected_by: ctx.user.id,
      };
      const { data, error } = await upsertAccount(admin, row);
      if (error) return json({ ok: false, error: `place_payment_accounts: ${error.message}` }, 500);
      account = data as AccountRow;
    } else if (input.replace) {
      setup = (await pendingAccountFor(admin, stripe, ctx, country, livemode)).stripe_account_id;
    } else if (account.owner_confirmed === false) {
      return json(CONFIRM_STRIPE, 409);
    }

    const base = new URL(returnUrl);
    base.searchParams.set("stripe", "return");
    const refresh = new URL(returnUrl);
    refresh.searchParams.set("stripe", "refresh");
    const link = await stripe("POST", "account_links", {
      account: setup ?? account.stripe_account_id,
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
