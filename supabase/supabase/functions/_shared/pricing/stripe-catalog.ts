// THE STRIPE CATALOG (MESITA-6460, pricing plan step 1): the three platform
// prices as Stripe Products and Prices on Mesita's own account, in the
// Premier universe (STRIPE_MODE: test unless Pato sets live and
// STRIPE_ALLOW_LIVE; this code never forces either).
//
//   place_create_cents → Product "Mesita Standard"     one-time
//   premier_pro_cents  → Product "Mesita Premier Pro"  yearly
//   premier_max_cents  → Product "Mesita Premier Max"  yearly
//
// Admin › Pricing stays the one place a price is set. admin-pricing-save
// calls ensureCatalogPrice for every key it saves (a save naming the retired
// premier_max_cents is refused, so its Price is never made anew): the Product
// is ensured by its fixed id (created when missing, reactivated when
// archived), and the Price by its lookup_key: an active Price at the saved
// amount is reused, otherwise a new one is created and takes the lookup_key
// over (transfer_lookup_key). The save then stores the Price id per key and
// mode in public.platform_stripe_prices. Nothing here is created by hand in
// the dashboard.
//
// Only ONE key's stored Price is charged by a Checkout: place_create_cents.
// The add Checkout (places/place-create-checkout.ts) reads it with
// readCatalogPrice and its plain form charges it as the place line: one
// payment, in US$. Dressed with the place's own words (withCheckoutLook,
// places/place-create-session.ts) the same line is an inline price_data at
// the same amount; the stored Price is charged when there is no look or
// Stripe refuses the dressed body.
// The two yearly Premier Prices are charged by nothing. Premier is one
// payment for one year, never a subscription: its Checkout
// (premier/premier-purchase.ts refillCheckoutParams) and the plan line of the
// add Checkout (places/place-create-session.ts) are `payment` mode with an
// inline price_data at the saved amount and name no Price id. Those two
// stored rows are only shown, by admin-pricing-get (`stripe_prices`).
//
// No secret key answers 503 `not_configured`, naming the env var (never a
// value). No stored row for the mode, or a stored row whose amount is not the
// saved price, is a miss: the read says so (with the stale row, when there is
// one) and the add checkout still opens at the saved amount, on the stored
// Product or an inline one, logging `catalog_price_missing` with the
// price_key (MESITA-6460: the paid add path was live before the catalog
// existed).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type ReadEnv, StripeError, type StripeCall } from "../integrations/stripe/stripe.ts";
import { PLATFORM_PRICE_CURRENCY, type PlatformPriceKey } from "./platform-prices.ts";

type CatalogEntry = {
  /** The Product's fixed id: the same on test and live, so ensuring it is idempotent. */
  productId: string;
  productName: string;
  /** The Price's lookup_key: the newest Price for this key carries it. */
  lookupKey: string;
  /** null: one-time. */
  interval: "year" | null;
};

export const STRIPE_CATALOG: Record<PlatformPriceKey, CatalogEntry> = {
  place_create_cents: { productId: "mesita_standard", productName: "Mesita Standard", lookupKey: "mesita_standard", interval: null },
  premier_pro_cents: { productId: "mesita_premier_pro", productName: "Mesita Premier Pro", lookupKey: "mesita_premier_pro_year", interval: "year" },
  premier_max_cents: { productId: "mesita_premier_max", productName: "Mesita Premier Max", lookupKey: "mesita_premier_max_year", interval: "year" },
};

const STRIPE_PRICES_TABLE = "platform_stripe_prices";

/** One stored catalog price for a key in a mode. Only the one for
 *  place_create_cents can be charged by a Checkout (see the header). */
export type CatalogPrice = {
  priceKey: PlatformPriceKey;
  livemode: boolean;
  productId: string;
  priceId: string;
  unitAmountCents: number;
};

/** The env var a missing Premier-universe key is fixed by, never its value.
 *  Live asked for without STRIPE_ALLOW_LIVE=true names STRIPE_ALLOW_LIVE
 *  (only Pato sets it); otherwise the mode's secret key. */
export function missingStripeKeyVar(read: ReadEnv = (n) => Deno.env.get(n)): string {
  const wantsLive = (read("STRIPE_MODE") ?? "").trim() === "live";
  if (wantsLive && (read("STRIPE_ALLOW_LIVE") ?? "").trim() !== "true") return "STRIPE_ALLOW_LIVE";
  return wantsLive ? "STRIPE_SECRET_KEY_LIVE" : "STRIPE_SECRET_KEY_TEST";
}

/** The 503 body a door answers when its Stripe secret key is missing. */
export function keyNotConfigured(envVar: string): { ok: false; code: "not_configured"; env_var: string; error: string } {
  return {
    ok: false,
    code: "not_configured",
    env_var: envVar,
    error: `${envVar} is not set on this server. Set it with: supabase secrets set ${envVar}=<value> (Pato only).`,
  };
}

/** The 503 body of a miss: the stored Price is missing or is not the saved
 *  amount. The add Checkout, the one reader, does not answer it: it falls
 *  back (see CatalogRead). */
function priceNotConfigured(key: PlatformPriceKey, livemode: boolean): { ok: false; code: "not_configured"; price_key: string; error: string } {
  const mode = livemode ? "live" : "test";
  return {
    ok: false,
    code: "not_configured",
    price_key: key,
    error: `No Stripe price is stored for ${key} in ${mode} mode (${STRIPE_PRICES_TABLE}). Save the price in Admin › Pricing: the save creates it.`,
  };
}

const isMissing = (err: unknown) => err instanceof StripeError && (err.httpStatus === 404 || err.code === "resource_missing");

/** The Product, created when missing and reactivated when archived. Throws. */
export async function ensureCatalogProduct(stripe: StripeCall, key: PlatformPriceKey): Promise<string> {
  const e = STRIPE_CATALOG[key];
  let product: Record<string, unknown> | null = null;
  try {
    product = await stripe("GET", `products/${encodeURIComponent(e.productId)}`);
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  if (!product) {
    await stripe("POST", "products", { id: e.productId, name: e.productName, metadata: { mesita_price_key: key } }, {
      idempotencyKey: `catalog-product-${e.productId}`,
    });
    return e.productId;
  }
  if (product.active === false || product.name !== e.productName) {
    await stripe("POST", `products/${encodeURIComponent(e.productId)}`, { active: true, name: e.productName });
  }
  return e.productId;
}

/** Does a Stripe Price charge exactly this key's amount and shape? Pure. */
function priceMatches(price: Record<string, unknown>, key: PlatformPriceKey, cents: number): boolean {
  const e = STRIPE_CATALOG[key];
  const product = typeof price.product === "string" ? price.product : (price.product as { id?: string } | null)?.id;
  const recurring = price.recurring as { interval?: string; interval_count?: number } | null | undefined;
  const shapeOk = e.interval === null ? !recurring : recurring?.interval === e.interval && (recurring.interval_count ?? 1) === 1;
  return price.active !== false && product === e.productId && price.currency === PLATFORM_PRICE_CURRENCY &&
    price.unit_amount === cents && shapeOk;
}

/** The Price a key charges at `cents`: the active Price under its lookup_key
 *  when it already charges that amount, else a new one that takes the
 *  lookup_key over. `tag` makes a retried save reuse its own create
 *  (Stripe's idempotency key). Throws on a Stripe failure. */
export async function ensureCatalogPrice(
  stripe: StripeCall,
  key: PlatformPriceKey,
  cents: number,
  livemode: boolean,
  tag: string,
): Promise<CatalogPrice> {
  const e = STRIPE_CATALOG[key];
  const productId = await ensureCatalogProduct(stripe, key);
  const list = await stripe("GET", "prices", { lookup_keys: [e.lookupKey], active: true, limit: 1 });
  const current = ((list.data ?? []) as Record<string, unknown>[])[0];
  if (current && priceMatches(current, key, cents)) {
    return { priceKey: key, livemode, productId, priceId: String(current.id), unitAmountCents: cents };
  }
  const created = await stripe("POST", "prices", {
    product: productId,
    currency: PLATFORM_PRICE_CURRENCY,
    unit_amount: cents,
    lookup_key: e.lookupKey,
    transfer_lookup_key: true,
    ...(e.interval ? { recurring: { interval: e.interval, interval_count: 1 } } : {}),
    metadata: { mesita_price_key: key },
  }, { idempotencyKey: `catalog-price-${key}-${cents}-${tag}` });
  const priceId = String(created.id ?? "");
  if (!priceId.startsWith("price_")) throw new Error(`stripe prices: no id for ${key}`);
  return { priceKey: key, livemode, productId, priceId, unitAmountCents: cents };
}

/** Store the Prices a save made, one row per key and mode. Throws. */
export async function storeCatalogPrices(admin: SupabaseClient, prices: CatalogPrice[], by: string): Promise<void> {
  if (prices.length === 0) return;
  const now = new Date().toISOString();
  const { error } = await admin.from(STRIPE_PRICES_TABLE).upsert(
    prices.map((p) => ({
      price_key: p.priceKey,
      livemode: p.livemode,
      stripe_product_id: p.productId,
      stripe_price_id: p.priceId,
      unit_amount_cents: p.unitAmountCents,
      currency: PLATFORM_PRICE_CURRENCY,
      updated_at: now,
      updated_by: by,
    })),
    { onConflict: "price_key,livemode" },
  );
  if (error) throw new Error(`${STRIPE_PRICES_TABLE}: ${error.message}`);
}

type StoredRow = { price_key: string; livemode: boolean; stripe_product_id: string; stripe_price_id: string; unit_amount_cents: number };

/** Every stored Price in one mode, by key. Throws. */
export async function readCatalogPrices(admin: SupabaseClient, livemode: boolean): Promise<Partial<Record<PlatformPriceKey, CatalogPrice>>> {
  const { data, error } = await admin
    .from(STRIPE_PRICES_TABLE)
    .select("price_key, livemode, stripe_product_id, stripe_price_id, unit_amount_cents")
    .eq("livemode", livemode);
  if (error) throw new Error(`${STRIPE_PRICES_TABLE}: ${error.message}`);
  const out: Partial<Record<PlatformPriceKey, CatalogPrice>> = {};
  for (const r of (data ?? []) as StoredRow[]) {
    if (!(r.price_key in STRIPE_CATALOG)) continue;
    out[r.price_key as PlatformPriceKey] = {
      priceKey: r.price_key as PlatformPriceKey,
      livemode: r.livemode,
      productId: r.stripe_product_id,
      priceId: r.stripe_price_id,
      unitAmountCents: Number(r.unit_amount_cents),
    };
  }
  return out;
}

/** A miss carries the 503 body a door that fails closed would answer, and
 *  the stored row for another amount when there is one (`stale`): its
 *  Product is real, so a door that falls back charges the saved amount on it. */
export type CatalogRead =
  | { ok: true; price: CatalogPrice }
  | { ok: false; status: 503; body: ReturnType<typeof priceNotConfigured>; stale?: CatalogPrice };

/** The stored Price for `key` at the saved `cents`; the add Checkout, its
 *  one caller, reads place_create_cents. No
 *  row, or a row for another amount, is a miss (see CatalogRead). A failed
 *  read throws. */
export async function readCatalogPrice(
  admin: SupabaseClient,
  key: PlatformPriceKey,
  cents: number,
  livemode: boolean,
): Promise<CatalogRead> {
  const all = await readCatalogPrices(admin, livemode);
  return catalogPriceFor(all[key], key, cents, livemode);
}

/** The same judgement on a row already read. Pure. */
function catalogPriceFor(row: CatalogPrice | undefined, key: PlatformPriceKey, cents: number, livemode: boolean): CatalogRead {
  if (!row || row.unitAmountCents !== cents || row.livemode !== livemode || !row.priceId) {
    const stale = row && row.livemode === livemode && row.productId ? row : undefined;
    return { ok: false, status: 503, body: priceNotConfigured(key, livemode), ...(stale ? { stale } : {}) };
  }
  return { ok: true, price: row };
}

/** THE METADATA every Checkout Session, Subscription
 *  (`subscription_data.metadata`) and, in payment mode, PaymentIntent of the
 *  pricing plan carries (plan "Implementation plan"): which kind of
 *  purchase, the place (the add's place_creation_payments row id until the
 *  place exists), the payer and the funnel flow. Stripe metadata is strings:
 *  an absent value is left out. Pure. */
export function planCheckoutMetadata(args: {
  kind: string;
  placeId: string;
  payerId: string;
  flowId?: string | null;
}): Record<string, string> {
  const out: Record<string, string> = { mesita_kind: args.kind, place_id: args.placeId, payer_id: args.payerId };
  if (args.flowId) out.flow_id = args.flowId;
  return out;
}
