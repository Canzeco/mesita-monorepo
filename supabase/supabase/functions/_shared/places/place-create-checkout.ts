// consumer-place-create-start's work past the door and the body check
// (MESITA-5448): wires config, Stripe and the address key into startPlaceCreate.
// consumer-place-create-get's pricing read lives here too (MESITA-5712).
// MESITA-6478: business-place-create's tier step (Business › Add and claim)
// calls the same three with `door: "business"`: the same prices, rows and
// Checkout lines; only the funnel's door differs, and the consumer app's
// "guests may add places" switch does not gate it (addDoorConfig).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import type { OpenRequest, UserRequest } from "../core/request.ts";
import { callerLimitRefusal, callerLimitSubject } from "../core/limits.ts";
import { flagOn } from "../core/flags.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "../consumers/stripe-customer.ts";
import { loadEnrichmentConfigStrict } from "../enrich/enrichment-config.ts";
import { readPlaceNoRefund } from "../wallet/checkout-copy-read.ts";
import { consumePreviewQuota } from "./create-quota.ts";
import { findPlaceByGooglePlaceId, placeHeldUnderOldId } from "./google-ids.ts";
import { fetchPlacePreview, readGooglePlacesKey, stripPlacesPrefix } from "../integrations/google/google-places.ts";
import { PRICES_UNREADABLE, readPlatformPrices, readPlatformPricesForCharge } from "../pricing/platform-prices.ts";
import { previewAddVerdict } from "./consumer-create-verdict.ts";
import { missingStripeKeyVar, readCatalogPrice } from "../pricing/stripe-catalog.ts";
import { partnerCodeForStart } from "../partners/code.ts";
import { fxStore, usdRate } from "../business/fx.ts";
import { runInBackground } from "../core/background.ts";
import { type AddDoor, type AddStep, type FunnelWrite, parseFlowId, stepsOnFlow, supabaseFunnel } from "./add-funnel.ts";
import {
  clientIp,
  heldPlaceAnswer,
  ipKeyOf,
  type StartAnswer,
  type StartDeps,
  startPlaceCreate,
} from "./place-create-start.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "./place-create-store.ts";
import { parseGooglePlaceId } from "./place-id.ts";
import { parsePlan, PLACE_CREATE_CURRENCY, placeCreateOptions, type PlaceCreateDb, type PlanTier } from "./place-create-row.ts";

/** The start's switches at one door (MESITA-6478). The consumer door obeys
 *  "guests may add places" (create_on_open); Business › Add and claim never
 *  did (putting its own place on Mesita is what the Business app is for, Pato
 *  2026-11-02), so it is always on there. Everything that prices or charges
 *  is the same at both doors. Pure. */
export function addDoorConfig(door: AddDoor, config: StartDeps["config"]): StartDeps["config"] {
  return door === "business" ? { ...config, createOnOpen: true } : config;
}

/** What both guest starts read from their body, signed in or not; anything
 *  they cannot use is the 400 `invalid` they answer. */
export function parsePlaceCreateStart(
  body: Record<string, unknown>,
): { ok: true; start: { googlePlaceId: string; name: string | null; returnUrl: string; plan: PlanTier } } | { ok: false; response: Response } {
  const invalid = (error: string) => ({ ok: false as const, response: json({ ok: false, code: "invalid", error }, 400) });
  const googlePlaceId = parseGooglePlaceId(body.google_place_id);
  const returnUrl = typeof body.return_url === "string" ? body.return_url : "";
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 300) : null;
  if (!googlePlaceId) return invalid("google_place_id is required");
  if (!isAllowedReturnUrl(returnUrl)) return invalid("return_url is not a Mesita address");
  const plan = parsePlan(body.plan);
  if (plan === null) return invalid("plan must be 0");
  return { ok: true, start: { googlePlaceId, name, returnUrl, plan } };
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
  const setup = await chargeSetup(admin, { consumer_id: user.id });
  if (setup instanceof Response) return setup;
  const { stripe, config } = setup;
  const answer = await startPlaceCreate({
    ...setupDeps(admin, setup, door),
    ensureCustomer: () => {
      if (!stripe) throw new Error("stripe_unavailable");
      return ensureCustomer(admin, stripe, user.id, user.email ?? null, setup.livemode);
    },
    // The place does not exist yet: only the payer can be the code's partner.
    checkPartnerCode: (raw) => partnerCodeForStart(admin, { raw, payerId: user.id }),
    ipKey: await ipKeyOf(env.serviceKey, address),
    checkAddable: (placeId) =>
      addableOnGoogle(admin, placeId, config, {
        // The same meter the preview takes before its paid Google read.
        meter: async (gid) => {
          const quota = await consumePreviewQuota(admin, user.id, gid, config.enrichConsumerCreatesPerDay);
          return quota.ok ? null : { status: quota.response.status, body: await quota.response.json() };
        },
        consumerId: user.id,
      }),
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

type ChargeSetup = {
  prices: Awaited<ReturnType<typeof readPlatformPricesForCharge>>["prices"];
  config: Awaited<ReturnType<typeof loadEnrichmentConfigStrict>>;
  plansOn: boolean;
  key: string | null;
  stripe: ReturnType<typeof stripeClient> | null;
  livemode: boolean;
};

/** What every paid start reads before it prices: Admin › Pricing strictly
 *  (MESITA-6375: a failed read or a missing row opens nothing, never the
 *  seed's price), Creation's config, the plan flag and this mode's
 *  Stripe key. The signed and the anonymous start read it the same way, so
 *  both charge the same amount (MESITA-6612). */
async function chargeSetup(admin: SupabaseClient, logFields: Record<string, unknown>): Promise<ChargeSetup | Response> {
  let prices: ChargeSetup["prices"];
  try {
    ({ prices } = await readPlatformPricesForCharge(admin));
  } catch (err) {
    console.error("[place-create-checkout] prices_unavailable", JSON.stringify({ ...logFields, error: errorMessage(err) }));
    return json(PRICES_UNREADABLE, 503);
  }
  const [config, plansOn] = await Promise.all([
    loadEnrichmentConfigStrict(admin),
    flagOn(admin, "genesis_premier_plans"),
  ]);
  const key = boostStripeKey() ?? null;
  return { prices, config, plansOn, key, stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
}

/** The start's deps that price and charge: one builder for both doors. */
function setupDeps(admin: SupabaseClient, setup: ChargeSetup, door: AddDoor) {
  const { config, prices, livemode, key } = setup;
  return {
    db: supabasePlaceCreateDb(admin),
    places: supabasePlaceDeps(admin),
    stripe: setup.stripe,
    livemode,
    config: addDoorConfig(door, {
      createOnOpen: config.enrichCreateOnOpenConsumer,
      paid: config.enrichConsumerCreatePaid,
      priceCents: prices.place_create_cents.default,
      startsPerIpHour: config.enrichConsumerCreateStartsPerIpHour,
      plansOn: setup.plansOn,
    }),
    prices,
    // MESITA-6460: the place line charges Admin › Pricing's stored Stripe
    // Price; a missing key is 503 not_configured, naming the fix; a missing
    // Price still opens at the saved amount, with a catalog_price_missing line.
    catalog: (placeCents: number) => readCatalogPrice(admin, "place_create_cents", placeCents, livemode),
    stripeKeyVar: key ? undefined : missingStripeKeyVar(),
    nowMs: Date.now(),
  } satisfies Partial<StartDeps>;
}

/** May this place be added? Its Google Details (one paid read, after the
 *  caller's meter) and the consumer-create verdict the preview shows. */
async function addableOnGoogle(
  admin: SupabaseClient,
  placeId: string,
  config: ChargeSetup["config"],
  opts: { meter: (gid: string) => Promise<StartAnswer | null>; consumerId: string | null },
): Promise<Awaited<ReturnType<NonNullable<StartDeps["checkAddable"]>>>> {
  const keyRes = readGooglePlacesKey();
  if (!keyRes.ok) return { status: 503, body: { ok: false, code: "google_unreachable", error: "Couldn't load that place right now." } };
  const gid = stripPlacesPrefix(placeId.trim());
  const metered = await opts.meter(gid);
  if (metered) return metered;
  const res = await fetchPlacePreview(gid, keyRes.key);
  if (!res.ok) {
    return res.reason === "not_found"
      ? { status: 404, body: { ok: false, code: "preview_not_found", error: "Couldn't find that place on Google." } }
      : { status: 502, body: { ok: false, code: "google_unreachable", error: "Couldn't load that place right now." } };
  }
  // The place Mesita already holds, under an ID Google changed (MESITA-7107):
  // it opens, before any payment.
  const held = await findPlaceByGooglePlaceId(admin, res.listing.id) ?? await placeHeldUnderOldId(admin, res.listing, keyRes.key);
  if (held === "unknown") {
    return { status: 503, body: { ok: false, code: "google_unreachable", error: "Couldn't check that place right now. Try again." } };
  }
  if (held) return heldPlaceAnswer(held);
  const verdict = await previewAddVerdict(admin, opts.consumerId, res.preview, config, { payingVisitor: opts.consumerId === null });
  return verdict.canAdd
    ? {
      country: res.preview.country ?? null,
      look: {
        address: res.preview.address,
        category: res.preview.category,
        country: res.preview.country ?? null,
        photoUrl: res.preview.photoUrl,
        photoAuthor: res.preview.photoAuthor,
      },
    }
    : { status: 200, body: { ok: false, code: verdict.code ?? "not_addable", error: verdict.message, reason: verdict.reason, values: verdict.values } };
}

/** MESITA-6612 (Pato 2026-12-10: "Primero agregas el negocio y luego lo
 *  reclamas"): the guest web's Add a place with no sign-in. The same start as
 *  the signed door, at the same price, with: no payer (the row's consumer_id
 *  is null), the place or the place + Premier (MESITA-6756), a referral code
 *  on either (MESITA-6759), no Stripe Customer,
 *  no add flow. Abuse limits: the address must be known; the Google read
 *  takes one slot of google_suggests_per_caller_hour by a keyed hash of the
 *  address (the suggest's own meter, Admin › Etcetera); every start that gets
 *  as far as the Google read takes one of Creation's starts per address per
 *  hour first, whatever the verdict (addressSlotFirst). Its row is marked
 *  anonymous (MESITA-6630): the only door that sets the mark. */
export async function startAnonymousPlaceCreateCheckout(
  ctx: OpenRequest & { req: Request },
  input: { googlePlaceId: string; name: string | null; returnUrl: string; plan: PlanTier; partnerCode?: unknown; language?: "en" | "es" | null },
): Promise<Response> {
  const { admin, env, req } = ctx;
  const address = clientIp(req.headers);
  if (address === "unknown") {
    return json({ ok: false, code: "address_unknown", error: "Couldn't start this payment. Try again." }, 400);
  }
  const setup = await chargeSetup(admin, { consumer_id: null });
  if (setup instanceof Response) return setup;
  const subject = await callerLimitSubject(req, env, null);
  const answer = await startPlaceCreate({
    ...setupDeps(admin, setup, "consumer"),
    ensureCustomer: () => Promise.resolve(null),
    checkPartnerCode: (raw) => partnerCodeForStart(admin, { raw, payerId: null }),
    ipKey: await ipKeyOf(env.serviceKey, address),
    // The address's start slot is spent before the code is looked up and the
    // paid Google read, so a refused code or verdict still costs one: one address reads at most
    // startsPerIpHour Details an hour on this door.
    addressSlotFirst: true,
    checkAddable: (placeId) =>
      addableOnGoogle(admin, placeId, setup.config, {
        meter: async () => {
          const refused = await callerLimitRefusal(admin, ANONYMOUS_START, "google_suggests_per_caller_hour", subject, {
            code: "slow_down",
            error: "Too many tries. Try again in an hour.",
          });
          return refused ? { status: refused.status, body: await refused.json() } : null;
        },
        consumerId: null,
      }),
  }, { consumerId: null, googlePlaceId: input.googlePlaceId, name: input.name, returnUrl: input.returnUrl, plan: input.plan, partnerCode: input.partnerCode, anonymous: true, language: input.language });
  return json(answer.body, answer.status);
}

const ANONYMOUS_START = "consumer-place-create-anonymous-start";

/** checkout_started on the flow, then the row tied to it. Never throws. */
async function checkoutStarted(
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

/** Stripe's page offers pesos at its own rate, about 4.7% over the ECB's (read
 *  2026-12-20: 20.9190 against 19.9888), so the box's estimate adds 5%. */
const STRIPE_PESO_MARKUP = 1.05;
/** A cold rate read fetches the ECB's: the price never waits longer for it. */
const PESO_RATE_WAIT_MS = 1500;

/** About how many pesos Stripe asks for one dollar (MESITA-7534), for the
 *  guest web's "≈ MX$". Only a label: the charge is always US dollars. Null
 *  with no usable rate, and the box then shows dollars alone. */
export async function approxPesosPerUsd(admin: SupabaseClient): Promise<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), PESO_RATE_WAIT_MS);
  });
  try {
    const fx = await Promise.race([usdRate(fxStore(admin), "MXN"), late]);
    return fx?.ok ? Number(fx.rate) * STRIPE_PESO_MARKUP : null;
  } finally {
    clearTimeout(timer);
  }
}

/** The pricing read: the price and the one product, the place (MESITA-7219).
 *  `partner_codes` says whether referral codes are on (MESITA-6759). Admin ›
 *  Pricing's price (MESITA-6354), the same in every country (MESITA-6388,
 *  MESITA-6405): no place is asked about, so a sent `google_place_id`
 *  changes nothing. */
export async function placeCreatePricing(
  admin: SupabaseClient,
  funnel?: { userId: string; sentFlowId: unknown; startFlow: boolean; door?: AddDoor },
): Promise<Record<string, unknown>> {
  const [config, noRefund, { prices }, codesOn] = await Promise.all([
    loadEnrichmentConfigStrict(admin),
    readPlaceNoRefund(admin),
    readPlatformPrices(admin),
    flagOn(admin, "genesis_partners"),
  ]);
  const placeCents = prices.place_create_cents.default;
  const body: Record<string, unknown> = {
    ok: true,
    paid: config.enrichConsumerCreatePaid,
    price_cents: placeCents,
    currency: PLACE_CREATE_CURRENCY,
    no_refund: noRefund,
    // MESITA-6759: whether the checkout shows the referral code field.
    partner_codes: codesOn,
    options: placeCreateOptions(placeCents),
  };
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
