// What the Apple Pay / Google Pay button needs before it draws: the buy's
// place and voucher gates, the kill switch and the wallet domain check
// (consumer-express-pay-setup, MESITA-5448). Writes no purchase rows.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readAccount } from "../business/payments.ts";
import { readVoucherPlace } from "./wallet.ts";
import { readMoneyConfig } from "./money-config.ts";
import { offerLines, voucherName, voucherOffer } from "./vouchers.ts";
import { basketUnits, type BasketItem } from "./voucher-basket.ts";
import { buyRefusal, specialBuyRefusal } from "./voucher-open.ts";
import { isSpecialVoucher } from "./money-state.ts";
import { specialGate } from "./special.ts";
import { toStripeAmount } from "./money.ts";
import { walletDomainsForSetup } from "../business/pm-domains.ts";
import { expressLabel, expressWalletsFor } from "./express-pay.ts";
import { paymentsLivemode, paymentsPublishableKey, paymentsStripeKey, type ReadEnv, stripeClient } from "../integrations/stripe/stripe.ts";

/** The express slot for `items` at `placeId`, or { available: false, code }. */
export async function expressPaySetup(
  admin: SupabaseClient,
  user: { id: string },
  input: { placeId: string; items: BasketItem[]; native?: boolean },
  /** The env reader; a parameter only so a test can answer it. */
  env?: ReadEnv,
): Promise<Response> {
  const { placeId } = input;
  const units = basketUnits(input.items);
  const kinds = input.items.map((i) => i.voucher);
  const no = (code: string) => json({ ok: true, available: false, code });

  const config = await readMoneyConfig(admin);
  if (config.express_wallets.length === 0) return no("disabled");

  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const place = placeRes.place;
  if (!place || place.state !== "active") return json({ ok: false, error: "This place can't sell vouchers" }, 404);

  const livemode = paymentsLivemode(env);
  // MESITA-7718: the buy door's Special gate, before the offer.
  const special = kinds.some(isSpecialVoucher);
  if (special && !(await specialGate(admin, config))) return no("special_off");
  const [offer, account] = await Promise.all([voucherOffer(admin, place, user.id, livemode, special ? { special: true } : undefined), readAccount(admin, placeId)]);
  for (const k of kinds) {
    const refusal = isSpecialVoucher(k) ? specialBuyRefusal(offer, k, account) : buyRefusal(offer, k, account);
    if (refusal) return no(refusal.code);
  }
  // No account that can charge: refused before any Stripe call.
  if (!account || !account.charges_enabled || account.livemode !== livemode) return no("no_account");
  // The wallet sheet is drawn for the account's own country; one Stripe has
  // not told us yet is not guessed (it was Mexico), the button just waits.
  if (!account.account_country) return no("no_account");

  const key = paymentsStripeKey(env);
  const publishableKey = paymentsPublishableKey(livemode, env);
  if (!key || !publishableKey) return json({ ok: false, error: "Payments are not available right now" }, 503);

  // MESITA-5929: payment method domains are the web's (Stripe's Express
  // Checkout Element on mesita.ai). The phone app's wallet sheet needs none,
  // so a native caller skips the check (no Stripe call, no stamp) and never
  // answers domains_inactive.
  const domains = input.native ? null : await walletDomainsForSetup(admin, stripeClient(key), {
    placeId,
    accountId: account.stripe_account_id,
    livemode,
    nowMs: Date.now(),
  });
  const wallets = expressWalletsFor(config.express_wallets, domains);
  if (wallets.length === 0) return no("domains_inactive");

  // MESITA-5551: the offer's own lines, the stored prices.
  const lines = offerLines(offer);
  const totalCents = units.reduce((sum, k) => sum + (lines[k]?.price_cents ?? 0), 0);
  const country = account.account_country.toUpperCase();
  return json({
    ok: true,
    available: true,
    wallets,
    publishable_key: publishableKey,
    stripe_account: account.stripe_account_id,
    amount_cents: toStripeAmount(totalCents, offer.currency),
    currency: offer.currency,
    country,
    label: expressLabel(units.length > 1 ? `${units.length} vouchers` : voucherName(units[0], offer.currency, lines[units[0]]?.price_cents), place.name ?? null),
  });
}
