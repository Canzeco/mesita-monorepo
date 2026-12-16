import { handleURLCallback, initStripe } from "@stripe/stripe-react-native";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { useEffect } from "react";

// STRIPE STARTS IN ONE PLACE (MESITA-5992). Every initStripe passes this
// build's link scheme, so a bank check that leaves for the bank's page (a
// redirect-based 3-D Secure) can come back to the app: Stripe returns to
// <scheme>://safepay, which useStripeReturn hands to Stripe and the link
// reader ignores (features/auth/links.ts).

/** This build's link scheme ("mesita", "mesita-dev"): app.config.ts's. */
function linkScheme(): string | undefined {
  const scheme = Constants.expoConfig?.scheme;
  return (Array.isArray(scheme) ? scheme[0] : scheme) || undefined;
}

/** Where a bank's page returns from Stripe's card sheet, the address useStripeReturn hands back. */
export function stripeReturnUrl(): string | undefined {
  const scheme = linkScheme();
  return scheme && `${scheme}://safepay`;
}

type StartOptions = { publishableKey: string; stripeAccountId?: string | null; merchantIdentifier?: string | null };

/** initStripe with the app's link scheme always set. */
export function startStripe(o: StartOptions): Promise<void> {
  return initStripe({
    publishableKey: o.publishableKey,
    stripeAccountId: o.stripeAccountId ?? undefined,
    merchantIdentifier: o.merchantIdentifier ?? undefined,
    // iOS returns through it. Android's Stripe SDK brings its own page back
    // by itself, so the scheme is not set there (setReturnUrlSchemeOnAndroid).
    urlScheme: linkScheme(),
  });
}

/** Root layout: the bank's page returning to the app is handed to Stripe,
 *  which closes it and finishes the check. */
export function useStripeReturn(): void {
  useEffect(() => {
    const sub = Linking.addEventListener("url", ({ url }) => {
      void handleURLCallback(url).catch(() => false);
    });
    return () => sub.remove();
  }, []);
}
