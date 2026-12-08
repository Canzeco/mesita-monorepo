import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// Premier's one read (web-business lib/business-api.ts getPremier):
// business-premier-get, the level guests see, the Upgrade days, the ad
// counts, the catalog, and the owner's shop while genesis_premier_plans is on.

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
});

export type PremierPack = z.infer<typeof pack>;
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
  };
}
