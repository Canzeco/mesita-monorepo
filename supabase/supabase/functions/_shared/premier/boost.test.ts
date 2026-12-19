// Premier's pure rules (MESITA-2925): the factor a level earns in the Area
// score, which Stripe key and mode Premier and payments use, and which return
// urls a Checkout may send a guest back to. The business plans' money rules
// left with the plans (MESITA-5423).

import { assertEquals } from "jsr:@std/assert@1";
import { type AreaCandidate, areaScore, premierFactor } from "../discovery/area-score.ts";
import { feedConfig } from "../discovery/rank-lanes-sql.ts";
import { DEFAULT_FEEDS, normalizeSignalParams } from "../discovery/discovery-feed-params.ts";
import type { Recipe } from "../discovery/pipeline-signals-score.ts";
import { premierFactorOf } from "./boost.ts";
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

Deno.test("premier: both paid tiers earn the one number; a Google stub is never Premier (MESITA-2925)", () => {
  assertEquals(premierFactor({ source: "mesita", premierTier: 0 }), 1);
  assertEquals(premierFactor({ source: "mesita", premierTier: 1 }), 2);
  assertEquals(premierFactor({ source: "mesita", premierTier: 2 }), 2);
  // A tier outside 0..2 earns no paid reach (MESITA-3041).
  assertEquals(premierFactor({ source: "mesita", premierTier: 3 }), 1);
  assertEquals(premierFactor({ source: "mesita" }), 1);
  assertEquals(premierFactor({ source: "google", premierTier: 3 }), 1);
});

// MESITA-6694: Premier's rank multiplier is Pato's one admin number,
// Premier on each row of the feed table (MESITA-7432), default 2.
Deno.test("Premier multiplier: 1 ranks Premier like no plan, 2 doubles its score; default 2, bounds 1–10 (MESITA-6694)", () => {
  const recipe: Recipe = { halfKm: null, distanceExp: null, googleExp: 0.5, foursquareExponent: 20, premierExp: 1, commerceFactor: 0 };
  const place = (premierTier: number): AreaCandidate => ({
    id: `p${premierTier}`,
    lat: null,
    lng: null,
    rating: 4.5,
    reviewCount: 400,
    familyKeys: ["dinner"],
    source: "mesita",
    premierTier,
    timingX: 1,
  });
  const score = (tier: number, premierMultiplier?: number) =>
    areaScore(place(tier), { location: { kind: "none" }, families: [], recipe, premierMultiplier }).final;
  const free = score(0);
  assertEquals(free > 0, true);
  // 1.0 changes nothing: a Premier place scores exactly like the same place with no plan.
  assertEquals(score(1, 1), free);
  // 2.0 doubles the Premier place's score (exponent 1); a free place never moves.
  assertEquals(score(1, 2), 2 * free);
  assertEquals(score(0, 2), free);
  assertEquals(score(0, 7), free);
  // Absent reads the default, 2.
  assertEquals(DEFAULT_FEEDS.proximity.premier, 2);
  assertEquals(score(1), score(1, 2));
  // The SQL rank gets the feed's own number; old Max days read as Premier.
  const feeds = { ...DEFAULT_FEEDS, map: { ...DEFAULT_FEEDS.map, premier: 2.5 } };
  const sent = feedConfig("map", { params: { feeds } });
  assertEquals([sent.premier1, sent.premier2], [2.5, 2.5]);
  assertEquals(feedConfig("pay", { params: { feeds } }).premier1, 1);
  assertEquals(premierFactorOf(1, Number.NaN), 2);
  // The stored value is clamped to 1–10, two decimals; missing reads the table.
  const stored = (premier?: number) => normalizeSignalParams({ feeds: { map: { premier } } }).feeds.map.premier;
  assertEquals([stored(), stored(0.5), stored(99), stored(2.345)], [2, 1, 10, 2.35]);
});
