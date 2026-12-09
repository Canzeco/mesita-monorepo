// consumer-place-create-start's work past the door and the body check
// (MESITA-5448): wires config, Stripe and the address key into startPlaceCreate.
// consumer-place-create-get's pricing read lives here too (MESITA-5712).
// MESITA-6478: business-place-create's tier step (Business › Add and claim)
// calls the same three with `door: "business"`: the same prices, rows and
// Checkout lines; only the funnel's door differs, and the consumer app's
// "guests may add places" switch does not gate it (addDoorConfig).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { flagOn } from "../core/flags.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "../premier/boost-writes.ts";
import { loadEnrichmentConfigStrict } from "../enrich/enrichment-config.ts";
import { readPlaceNoRefund } from "../wallet/money-config.ts";
import { consumePreviewQuota } from "./create-quota.ts";
import { fetchPlacePreview, readGooglePlacesKey, stripPlacesPrefix } from "../integrations/google/google-places.ts";
import { premierPackCentsFor, PRICES_UNREADABLE, readPlatformPrices, readPlatformPricesForCharge } from "../pricing/platform-prices.ts";
import { previewAddVerdict } from "./consumer-create-verdict.ts";
import { missingStripeKeyVar, readCatalogPrice } from "../pricing/stripe-catalog.ts";
import { partnerCodeForStart } from "../partners/code.ts";
import { runInBackground } from "../core/background.ts";
import { type AddDoor, type AddStep, type FunnelWrite, parseFlowId, stepsOnFlow, supabaseFunnel } from "./add-funnel.ts";
import { TIER_PRICE_KEY } from "../premier/subscription-checkout.ts";
import {
  clientIp,
  ipKeyOf,
  PLACE_CREATE_CURRENCY,
  placeCreateOptions,
  type PlaceCreateDb,
  type PlanTier,
  type StartDeps,
  startPlaceCreate,
  supabasePlaceCreateDb,
  supabasePlaceDeps,
} from "./place-create-payment.ts";

/** The start's switches at one door (MESITA-6478). The consumer door obeys
 *  "guests may add places" (create_on_open); Business › Add and claim never
 *  did (putting its own place on Mesita is what the Business app is for, Pato
 *  2026-11-02), so it is always on there. Everything that prices or charges
 *  is the same at both doors. Pure. */
export function addDoorConfig(door: AddDoor, config: StartDeps["config"]): StartDeps["config"] {
  return door === "business" ? { ...config, createOnOpen: true } : config;
}

/** The paid add's answer; `headers` are the request's (the caller's address). */
export async function startPlaceCreateCheckout(
  ctx: UserRequest & { headers: Headers },
  input: { googlePlaceId: string; name: string | null; returnUrl: string; plan: PlanTier; partnerCode?: unknown; flowId?: unknown; door?: AddDoor },
): Promise<Response> {
  const { admin, user, env, headers } = ctx;
  const { googlePlaceId, name, returnUrl, plan, partnerCode } = input;
  const door: AddDoor = input.door ?? "consumer";

  const address = clientIp(headers);
  if (address === "unknown") {
    return json({ ok: false, code: "address_unknown", error: "Couldn't start this payment. Try again." }, 400);
  }
  // MESITA-6375: the door that charges reads Admin › Pricing strictly; a
  // failed read or a missing row opens nothing (never the seed's price).
  let prices: Awaited<ReturnType<typeof readPlatformPricesForCharge>>["prices"];
  try {
    ({ prices } = await readPlatformPricesForCharge(admin));
  } catch (err) {
    console.error("[place-create-checkout] prices_unavailable", JSON.stringify({ consumer_id: user.id, error: err instanceof Error ? err.message : String(err) }));
    return json(PRICES_UNREADABLE, 503);
  }
  const [config, plansOn, subscriptionsOn] = await Promise.all([
    loadEnrichmentConfigStrict(admin),
    flagOn(admin, "genesis_premier_plans"),
    // MESITA-6466: on, Pro and Max at add are a yearly subscription.
    flagOn(admin, "premier_subscriptions"),
  ]);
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
    // The place does not exist yet: only the payer can be the code's partner.
    checkPartnerCode: (raw) => partnerCodeForStart(admin, { raw, payerId: user.id }),
    config: addDoorConfig(door, {
      createOnOpen: config.enrichCreateOnOpenConsumer,
      paid: config.enrichConsumerCreatePaid,
      priceCents: prices.place_create_cents.default,
      startsPerIpHour: config.enrichConsumerCreateStartsPerIpHour,
      plansOn,
      subscriptionsOn,
    }),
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
        ? { country: res.preview.country ?? null }
        : { status: 200, body: { ok: false, code: verdict.code ?? "not_addable", error: verdict.message, reason: verdict.reason, values: verdict.values } };
    },
    prices,
    // MESITA-6460: the place line charges Admin › Pricing's stored Stripe
    // Price; a missing key is 503 not_configured, naming the fix; a missing
    // Price still opens at the saved amount, with a catalog_price_missing line.
    catalog: (placeCents) => readCatalogPrice(admin, "place_create_cents", placeCents, livemode),
    planCatalog: (tier, cents) => readCatalogPrice(admin, TIER_PRICE_KEY[tier], cents, livemode),
    stripeKeyVar: key ? undefined : missingStripeKeyVar(),
    nowMs: Date.now(),
  }, { consumerId: user.id, googlePlaceId, name, returnUrl, plan, partnerCode });
  const rowId = answer.status === 200 ? (answer.body as { url?: unknown; row_id?: unknown }).row_id : undefined;
  if (typeof rowId === "string" && typeof (answer.body as { url?: unknown }).url === "string") {
    // MESITA-6390: a Checkout opened. Past the answer: the step lands on the
    // guest's own flow (or a fresh one), and the row keeps that flow so its
    // moves to paid, created and expired write their steps.
    runInBackground(checkoutStarted(supabaseFunnel(admin), supabasePlaceCreateDb(admin), { rowId, userId: user.id, sentFlowId: input.flowId, door }));
  }
  return json(answer.body, answer.status);
}

/** checkout_started on the flow, then the row tied to it. Never throws. */
export async function checkoutStarted(
  write: FunnelWrite,
  db: Pick<PlaceCreateDb, "setFlow">,
  input: { rowId: string; userId: string; sentFlowId: unknown; door?: AddDoor },
): Promise<void> {
  const flowId = await stepsOnFlow(write, { sentFlowId: input.sentFlowId, userId: input.userId, door: input.door ?? "consumer", steps: ["checkout_started"] });
  if (!flowId || !db.setFlow) return;
  try {
    await db.setFlow(input.rowId, flowId);
  } catch (err) {
    console.error("[add-funnel] set_flow failed", JSON.stringify({ row_id: input.rowId, error: String(err) }));
  }
}

/** The pricing read: the price, and with `genesis_premier_plans` on the
 *  three products (place only, + Pro, + Max), Pro recommended. With
 *  `premier_subscriptions` on (MESITA-6466) the three are always shown,
 *  Standard picked first, Pro and Max with their renewal date and yearly
 *  price, `mode: "subscription"` and `partner_codes: false` (referral
 *  discounts do not apply). Admin ›
 *  Pricing's prices (MESITA-6354), one per product, the same in every country
 *  (MESITA-6388, MESITA-6405): no place is asked about, so a sent
 *  `google_place_id` changes nothing. */
export async function placeCreatePricing(
  admin: SupabaseClient,
  funnel?: { userId: string; sentFlowId: unknown; startFlow: boolean; door?: AddDoor },
): Promise<Record<string, unknown>> {
  const [config, noRefund, plansOn, subscriptionsOn, { prices }] = await Promise.all([
    loadEnrichmentConfigStrict(admin),
    readPlaceNoRefund(admin),
    flagOn(admin, "genesis_premier_plans"),
    flagOn(admin, "premier_subscriptions"),
    readPlatformPrices(admin),
  ]);
  const placeCents = prices.place_create_cents.default;
  const body: Record<string, unknown> = {
    ok: true,
    paid: config.enrichConsumerCreatePaid,
    price_cents: placeCents,
    currency: PLACE_CREATE_CURRENCY,
    no_refund: noRefund,
  };
  if (subscriptionsOn) {
    body.options = placeCreateOptions(placeCents, premierPackCentsFor(prices), { nowMs: Date.now() });
    body.mode = "subscription";
    body.partner_codes = false;
  } else if (plansOn) body.options = placeCreateOptions(placeCents, premierPackCentsFor(prices));
  // MESITA-6390: a client that carries an add flow names it (`flow_id`) or
  // asks for one (`start_flow: true`); a paid add's answer showed the tiers.
  // A read that does neither writes nothing.
  const sent = parseFlowId(funnel?.sentFlowId);
  const steps: AddStep[] = body.paid === true ? ["tier_shown"] : !sent && funnel?.startFlow ? ["add_started"] : [];
  if (funnel && (sent || funnel.startFlow) && steps.length > 0) {
    const flowId = await stepsOnFlow(supabaseFunnel(admin), { sentFlowId: sent, userId: funnel.userId, door: funnel.door ?? "consumer", steps });
    if (flowId) body.flow_id = flowId;
  }
  return body;
}
