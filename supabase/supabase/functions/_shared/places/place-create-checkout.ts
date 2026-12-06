// consumer-place-create-start's work past the door and the body check
// (MESITA-5448): wires config, Stripe and the address key into startPlaceCreate.
// consumer-place-create-get's pricing read lives here too (MESITA-5712).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { flagOn } from "../core/flags.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "../premier/boost-writes.ts";
import { loadEnrichmentConfigStrict } from "../enrich/enrichment-config.ts";
import { readPlaceNoRefund } from "../wallet/money-config.ts";
import { consumePreviewQuota, takePlaceAddSlot } from "./create-quota.ts";
import { fetchPlacePreview, readGooglePlacesKey, stripPlacesPrefix } from "../integrations/google/google-places.ts";
import { previewAddVerdict } from "./consumer-create-verdict.ts";
import { partnerCodeForStart } from "../partners/code.ts";
import {
  clientIp,
  ipKeyOf,
  PLACE_CREATE_CURRENCY,
  placeCreateOptions,
  type PlanTier,
  startPlaceCreate,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
} from "./place-create-payment.ts";

/** The paid add's answer; `headers` are the request's (the caller's address). */
export async function startPlaceCreateCheckout(
  ctx: UserRequest & { headers: Headers },
  input: { googlePlaceId: string; name: string | null; returnUrl: string; plan: PlanTier; partnerCode?: unknown },
): Promise<Response> {
  const { admin, user, env, headers } = ctx;
  const { googlePlaceId, name, returnUrl, plan, partnerCode } = input;

  const address = clientIp(headers);
  if (address === "unknown") {
    return json({ ok: false, code: "address_unknown", error: "Couldn't start this payment. Try again." }, 400);
  }
  const [config, plansOn] = await Promise.all([loadEnrichmentConfigStrict(admin), flagOn(admin, "genesis_premier_plans")]);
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
    // The place does not exist yet: only the payer can be the code's partner.
    checkPartnerCode: (raw) => partnerCodeForStart(admin, { raw, payerId: user.id }),
    config: {
      createOnOpen: config.enrichCreateOnOpenConsumer,
      paid: config.enrichConsumerCreatePaid,
      priceCents: config.enrichConsumerCreatePriceCents,
      startsPerIpHour: config.enrichConsumerCreateStartsPerIpHour,
      plansOn,
    },
    ipKey: await ipKeyOf(env.serviceKey, address),
    checkAddable: async (placeId) => {
      const keyRes = readGooglePlacesKey();
      if (!keyRes.ok) return { status: 503, body: { ok: false, code: "google_unreachable", error: "Couldn't load that place right now." } };
      // The same meter the preview takes before its paid Google read.
      const quota = await consumePreviewQuota(admin, user.id, stripPlacesPrefix(placeId.trim()), config.enrichConsumerCreatesPerDay);
      if (!quota.ok) return { status: quota.response.status, body: await quota.response.json() };
      const res = await fetchPlacePreview(stripPlacesPrefix(placeId.trim()), keyRes.key);
      if (!res.ok) {
        return res.reason === "not_found"
          ? { status: 404, body: { ok: false, code: "preview_not_found", error: "Couldn't find that place on Google." } }
          : { status: 502, body: { ok: false, code: "google_unreachable", error: "Couldn't load that place right now." } };
      }
      const verdict = await previewAddVerdict(admin, user.id, res.preview, config);
      return verdict.canAdd
        ? null
        : { status: 200, body: { ok: false, code: verdict.code ?? "not_addable", error: verdict.message, reason: verdict.reason, values: verdict.values } };
    },
    nowMs: Date.now(),
  }, { consumerId: user.id, googlePlaceId, name, returnUrl, plan, partnerCode });
  return json(answer.body, answer.status);
}

/** The pricing read: today's one price, and with `genesis_premier_plans` on
 *  the three products (place only, + Pro, + Max), Pro recommended. */
export async function placeCreatePricing(admin: SupabaseClient): Promise<Record<string, unknown>> {
  const [config, noRefund, plansOn] = await Promise.all([
    loadEnrichmentConfigStrict(admin),
    readPlaceNoRefund(admin),
    flagOn(admin, "genesis_premier_plans"),
  ]);
  const body: Record<string, unknown> = {
    ok: true,
    paid: config.enrichConsumerCreatePaid,
    price_cents: config.enrichConsumerCreatePriceCents,
    currency: PLACE_CREATE_CURRENCY,
    no_refund: noRefund,
  };
  if (plansOn) body.options = placeCreateOptions(config.enrichConsumerCreatePriceCents);
  return body;
}
