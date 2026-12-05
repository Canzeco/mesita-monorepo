// consumer-place-create-start's work past the door and the body check
// (MESITA-5448): wires config, Stripe and the address key into startPlaceCreate.

import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "../premier/boost-writes.ts";
import { loadEnrichmentConfig } from "../enrich/enrichment-config.ts";
import { takePlaceAddSlot } from "./create-quota.ts";
import {
  clientIp,
  ipKeyOf,
  startPlaceCreate,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
} from "./place-create-payment.ts";

/** The paid add's answer; `headers` are the request's (the caller's address). */
export async function startPlaceCreateCheckout(
  ctx: UserRequest & { headers: Headers },
  input: { googlePlaceId: string; name: string | null; returnUrl: string },
): Promise<Response> {
  const { admin, user, env, headers } = ctx;
  const { googlePlaceId, name, returnUrl } = input;

  const config = await loadEnrichmentConfig(admin);
  const key = boostStripeKey();
  const stripe = key ? stripeClient(key) : null;
  const livemode = boostLivemode();
  const answer = await startPlaceCreate({
    db: supabasePlaceCreateDb(admin),
    places: supabasePlaceDeps(admin),
    stripe,
    livemode,
    ensureCustomer: () => {
      if (!stripe) throw new Error("stripe_unavailable");
      return ensureCustomer(admin, stripe, user.id, user.email ?? null, livemode);
    },
    takeAddSlot: () => takePlaceAddSlot(admin, user.id),
    config: {
      createOnOpen: config.enrichCreateOnOpenConsumer,
      paid: config.enrichConsumerCreatePaid,
      priceCents: config.enrichConsumerCreatePriceCents,
      startsPerIpHour: config.enrichConsumerCreateStartsPerIpHour,
    },
    ipKey: await ipKeyOf(env.serviceKey, clientIp(headers)),
    nowMs: Date.now(),
  }, { consumerId: user.id, googlePlaceId, name, returnUrl });
  return json(answer.body, answer.status);
}
