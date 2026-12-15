import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// Premier's one read (web-business lib/business-api.ts getPremier):
// business-premier-get, the level guests see, the Upgrade days, the ad
// counts, the catalog, and the owner's shop while genesis_premier_plans is on;
// with premier_subscriptions on, the place's subscription (MESITA-6473).

const tier = z.union([z.literal(1), z.literal(2)]);
const pack = z.object({
  tier,
  days: z.number(),
  price_cents: z.number(),
  currency: z.string(),
  kind: z.enum(["new", "upgrade", "renew"]).optional().catch(undefined),
  ends_at: z.string().optional().catch(undefined),
  available: z.boolean().catch(false),
  code: z.string().optional().catch(undefined),
});
const upgrade = z.object({ tier: z.number(), starts_at: z.string(), ends_at: z.string(), origin: z.string().catch("mesita") });
const catalogLine = z.object({ tier: z.number(), days: z.number(), price_cents: z.number(), currency: z.string() });

// MESITA-6473: the place's yearly subscription while premier_subscriptions is on.
const subscription = z.object({
  id: z.string(),
  tier,
  status: z.enum(["active", "past_due"]).catch("active"),
  renews: z.boolean().catch(true),
  period_end: z.string().nullable().catch(null),
  price_cents: z.number().catch(0),
  currency: z.string().catch("USD"),
  payer: z.enum(["you", "guest"]).catch("guest"),
  can_toggle: z.boolean().catch(false),
  can_turn_on: z.boolean().catch(false),
  upgrade: z.enum(["available", "past_due"]).nullable().catch(null),
});

const read = z.object({
  role: z.string().catch("owner"),
  level: z.number().catch(0),
  upgrades: z.array(upgrade).catch([]),
  ads: z.object({ impressions: z.coerce.number().catch(0), taps: z.coerce.number().catch(0) }).catch({ impressions: 0, taps: 0 }),
  catalog: z.array(catalogLine).optional().catch(undefined),
  plans: z.boolean().optional().catch(undefined),
  plan: z.object({ tier, ends_at: z.string() }).nullish().catch(null),
  packs: z.array(pack).optional().catch(undefined),
  no_refund: z.object({ en: z.string(), es: z.string().catch("") }).nullish().catch(null),
  subscriptions: z.boolean().optional().catch(undefined),
  subscription: subscription.nullish().catch(null),
});

export type PremierPack = z.infer<typeof pack>;
export type PremierSubscription = z.infer<typeof subscription>;
export type PremierUpgrade = z.infer<typeof upgrade>;
export type PremierCatalogLine = { tier: 1 | 2; days: number; price_cents: number; currency: string };
export type PremierShop = { plan: { tier: 1 | 2; ends_at: string } | null; packs: PremierPack[]; noRefund: { en: string; es: string } | null };
export type PlacePremier = {
  role: string;
  level: 0 | 1 | 2;
  upgrades: PremierUpgrade[];
  ads: { impressions: number; taps: number };
  catalog: PremierCatalogLine[];
  shop: PremierShop | null;
  /** premier_subscriptions is on: the subscription stands in for the packs. */
  subscriptions: boolean;
  subscription: PremierSubscription | null;
};

export async function getPremier(placeId: string, signal?: AbortSignal): Promise<PlacePremier> {
  const d = await callBusiness("business-premier-get", { place_id: placeId }, read, { signal });
  return {
    role: d.role,
    level: d.level === 1 || d.level === 2 ? d.level : 0,
    upgrades: d.upgrades,
    ads: d.ads,
    catalog: (d.catalog ?? []).filter((c): c is PremierCatalogLine => (c.tier === 1 || c.tier === 2) && c.price_cents > 0),
    shop: d.plans === true ? { plan: d.plan ?? null, packs: d.packs ?? [], noRefund: d.no_refund ?? null } : null,
    subscriptions: d.subscriptions === true,
    subscription: d.subscriptions === true ? d.subscription ?? null : null,
  };
}

/** Renewal off (business-premier-renewal, MESITA-6468; the card is
 *  MESITA-6473's). The phone only turns renewal off: turning it on buys
 *  another year, which the phone never sells (docs/mobile-app/store-rules.md). */
export async function turnOffPremierRenewal(placeId: string): Promise<{ renews: boolean }> {
  return await callBusiness("business-premier-renewal", { place_id: placeId, action: "renewal_off" }, z.object({ renews: z.boolean().catch(false) }), {
    mutation: true,
  });
}
