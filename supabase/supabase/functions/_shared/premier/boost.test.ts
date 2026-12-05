// Premier's pure rules (MESITA-2925): the factor a level earns in the Area
// score, which Stripe key and mode Premier and payments use, and which return
// urls a Checkout may send a guest back to. The business plans' money rules
// left with the plans (MESITA-5423).

import { assertEquals } from "jsr:@std/assert@1";
import { premierFactor } from "../discovery/area-score.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, paymentsLivemode, paymentsStripeKey } from "../integrations/stripe/stripe.ts";

Deno.test("return urls: mesita.ai hosts and local dev only, never a vercel.app (MESITA-4395, MESITA-5571)", () => {
  assertEquals(isAllowedReturnUrl("https://mesita.ai/pay"), true);
  assertEquals(isAllowedReturnUrl("https://www.mesita.ai/pay"), true);
  assertEquals(isAllowedReturnUrl("https://business.mesita.ai/places/p/payments"), true);
  assertEquals(isAllowedReturnUrl("http://localhost:3000/pay"), true);
  assertEquals(isAllowedReturnUrl("http://127.0.0.1:3000/pay"), true);
  assertEquals(isAllowedReturnUrl("https://mesita-web-consumer-git-pr-canzeco.vercel.app/pay?x=1"), false);
  assertEquals(isAllowedReturnUrl("https://mesita-web-business-canzeco.vercel.app/places/p/payments"), false);
  assertEquals(isAllowedReturnUrl("https://mesita.ai.evil.com/pay"), false);
  assertEquals(isAllowedReturnUrl("https://evilmesita.ai/pay"), false);
  assertEquals(isAllowedReturnUrl("https://preview-x.vercel.app/p"), false);
  assertEquals(isAllowedReturnUrl("https://mesita-web-consumer.vercel.app/pay"), false);
  assertEquals(isAllowedReturnUrl("https://evil-mesita-web-x-canzeco.vercel.app/pay"), false);
  assertEquals(isAllowedReturnUrl("https://mesita-web-x-canzeco.vercel.app.evil.com/pay"), false);
  assertEquals(isAllowedReturnUrl("http://mesita.ai/pay"), false);
});

Deno.test("premier: test mode unless live is set AND allowed; never the other mode's key", () => {
  const env = (vars: Record<string, string>) => (k: string) => vars[k];
  assertEquals(boostStripeKey(env({ STRIPE_SECRET_KEY_TEST: "sk_test" })), "sk_test");
  assertEquals(boostStripeKey(env({ STRIPE_MODE: "live", STRIPE_SECRET_KEY_LIVE: "sk_live" })), null);
  assertEquals(
    boostStripeKey(env({ STRIPE_MODE: "live", STRIPE_ALLOW_LIVE: "true", STRIPE_SECRET_KEY_LIVE: "sk_live", STRIPE_SECRET_KEY_TEST: "sk_test" })),
    "sk_live",
  );
  assertEquals(boostLivemode(env({ STRIPE_MODE: "live" })), false);
  assertEquals(boostLivemode(env({ STRIPE_MODE: "live", STRIPE_ALLOW_LIVE: "true" })), true);
});

Deno.test("payments have their own mode: Premier going live never takes payments live (MESITA-3279)", () => {
  const env = (vars: Record<string, string>) => (k: string) => vars[k];
  const keys = { STRIPE_ALLOW_LIVE: "true", STRIPE_SECRET_KEY_LIVE: "sk_live", STRIPE_SECRET_KEY_TEST: "sk_test" };
  // Premier live, payments untouched: payments stay on the test key.
  assertEquals(paymentsStripeKey(env({ ...keys, STRIPE_MODE: "live" })), "sk_test");
  assertEquals(paymentsLivemode(env({ ...keys, STRIPE_MODE: "live" })), false);
  // Payments live, Premier untouched: Premier stays on the test key.
  assertEquals(paymentsStripeKey(env({ ...keys, PAYMENTS_STRIPE_MODE: "live" })), "sk_live");
  assertEquals(paymentsLivemode(env({ ...keys, PAYMENTS_STRIPE_MODE: "live" })), true);
  assertEquals(boostStripeKey(env({ ...keys, PAYMENTS_STRIPE_MODE: "live" })), "sk_test");
  assertEquals(boostLivemode(env({ ...keys, PAYMENTS_STRIPE_MODE: "live" })), false);
  // The same guard: live without STRIPE_ALLOW_LIVE is refused, never the test key.
  assertEquals(paymentsStripeKey(env({ PAYMENTS_STRIPE_MODE: "live", STRIPE_SECRET_KEY_LIVE: "sk_live", STRIPE_SECRET_KEY_TEST: "sk_test" })), null);
  assertEquals(paymentsLivemode(env({ PAYMENTS_STRIPE_MODE: "live" })), false);
});

Deno.test("premier: the factor is the tier's number; a Google stub is never Premier (MESITA-2925)", () => {
  assertEquals(premierFactor({ source: "mesita", premierTier: 0 }), 1);
  assertEquals(premierFactor({ source: "mesita", premierTier: 1 }), 2);
  assertEquals(premierFactor({ source: "mesita", premierTier: 2 }), 3);
  // A tier outside 0..2 earns no paid reach (MESITA-3041).
  assertEquals(premierFactor({ source: "mesita", premierTier: 3 }), 1);
  assertEquals(premierFactor({ source: "mesita" }), 1);
  assertEquals(premierFactor({ source: "google", premierTier: 3 }), 1);
});
