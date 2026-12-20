"use server";

// The place's Premier page: its read, the subscription's Checkout and its
// renewal.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { RefillOrigin } from "@/lib/premier-origin";
import type { SeatRole } from "@/lib/roles";
import { word } from "@/i18n/word";

// ── Premier ─────────────────────────────────────────────────────────────

/** One run of guest Upgrade days, running or queued (MESITA-5423: a place
 *  never buys a plan; guests upgrade it, or Mesita gives it days). */
type PremierUpgrade = { tier: number; starts_at: string; ends_at: string; origin: RefillOrigin };

/** One plan as the server would sell it now (MESITA-5733): its kind, the
 *  amount in the smallest unit of `currency`, and the end date after buying.
 *  `available` false carries the refusal `code` ("owner_only" for an editor). */
export type PremierPack = {
  tier: 1 | 2;
  days: number;
  price_cents: number;
  currency: string;
  kind?: "new" | "upgrade" | "renew";
  ends_at?: string;
  available: boolean;
  code?: string;
  /** With partner codes on (MESITA-5763): what this plan costs with a valid
   *  partner code, the server's amount, in the same unit. */
  with_code_cents?: number;
};

/** The place's Premier subscription (MESITA-7478): what the owner buys in
 *  Mesita Business, a yearly Stripe subscription on Mesita's own account.
 *  `mine`: the reader's card pays it, so they may turn renewal off and on. */
export type PremierSubscription = {
  status: "active" | "past_due";
  /** Will it charge again by itself? */
  renews: boolean;
  /** The next charge, or the end when it will not renew. */
  period_end: string | null;
  amount_cents: number;
  currency: string;
  mine: boolean;
  /** Who turned renewal off: owner, owner_changed, place_off. */
  stop_reason: string | null;
  /** past_due and mine: Stripe's page to pay the failed renewal. */
  invoice_url?: string;
};

/** What the Subscribe button would do now: available, or the refusal `code`
 *  (owner_only, subscribed, in_progress, or the place's own). */
export type PremierSubscribe = {
  available: boolean;
  code?: string;
  price_cents: number;
  currency: string;
  /** Set when the place has paid days left: the card is first charged then. */
  first_charge_at: string | null;
};

/** What became of the Checkout the owner just came back from. */
type PremierPurchase = { status: string; line: string; tier: number; ends_at: string | null };

/** The owner's shop, present only with genesis_premier_plans on (MESITA-5749). */
export type PremierShop = {
  /** The plan running now and the end of its days, renewals counted; null for none. */
  plan: { tier: 1 | 2; ends_at: string } | null;
  packs: PremierPack[];
  /** The configured no-refunds line. */
  no_refund: { en: string; es: string } | null;
  /** The place's subscription, or null for none (MESITA-7478). */
  subscription: PremierSubscription | null;
  /** The Subscribe offer; null from a server that does not answer it yet. */
  subscribe: PremierSubscribe | null;
  /** With `session_id` only: that purchase, or null when it is not the caller's. */
  purchase?: PremierPurchase | null;
};

/** The place's Premier (business-premier-get): the level, the Upgrade days
 *  and the ad counts; `shop` only while genesis_premier_plans is on. */
export type PlacePremier = {
  role: SeatRole | "superadmin";
  /** The level guests see now: 0 none, 1 Pro, 2 Max. */
  level: number;
  /** Running and queued Upgrade days, in run order. */
  upgrades: PremierUpgrade[];
  /** How often an ad slot showed this place, and how often a guest opened it (MESITA-4460). */
  ads: { impressions: number; taps: number };
  /** Pro and Max as a guest buys them in the Mesita app (MESITA-6246), shown
   *  read-only: a place is never billed. */
  catalog: PremierCatalogLine[];
  shop: PremierShop | null;
};

type PremierCatalogLine = { tier: 1 | 2; days: number; price_cents: number; currency: string };

type PremierRead = Omit<PlacePremier, "shop" | "catalog"> & {
  catalog?: PremierCatalogLine[];
  plans?: boolean;
  plan?: PremierShop["plan"];
  packs?: PremierPack[];
  no_refund?: PremierShop["no_refund"];
  subscription?: PremierSubscription | null;
  subscribe?: PremierSubscribe | null;
  purchase?: PremierPurchase | null;
};

/** `sessionId` is Checkout's return (`?refill=`): the read then settles and
 *  answers that purchase. */
export async function getPremier(placeId: string, sessionId?: string | null): Promise<Result<PlacePremier>> {
  const r = await efInvoke<PremierRead>("business-premier-get", {
    place_id: placeId,
    ...(sessionId ? { session_id: sessionId } : {}),
  });
  if (!r.ok) return fail(r);
  const d = r.data;
  const shop: PremierShop | null = d.plans === true
    ? {
      plan: d.plan ?? null,
      packs: Array.isArray(d.packs) ? d.packs : [],
      no_refund: d.no_refund ?? null,
      subscription: d.subscription && (d.subscription.status === "active" || d.subscription.status === "past_due") ? d.subscription : null,
      subscribe: d.subscribe && typeof d.subscribe.price_cents === "number" ? d.subscribe : null,
      ...("purchase" in d ? { purchase: d.purchase ?? null } : {}),
    }
    : null;
  return {
    ok: true,
    data: {
      role: d.role,
      level: typeof d.level === "number" ? d.level : 0,
      upgrades: Array.isArray(d.upgrades) ? d.upgrades : [],
      ads: { impressions: Number(d.ads?.impressions) || 0, taps: Number(d.ads?.taps) || 0 },
      catalog: Array.isArray(d.catalog) ? d.catalog.filter((c) => (c.tier === 1 || c.tier === 2) && c.price_cents > 0) : [],
      shop,
    },
  };
}

/** The owner subscribes to Premier (business-premier-start, MESITA-7478): a
 *  yearly Stripe subscription on Mesita's own account. The server names the
 *  price and answers the Stripe Checkout url. `returnUrl` is this place's
 *  Premier page. Anyone but the owner is refused 403 owner_only. No referral
 *  code: a code is the one-time year's, bought in the Mesita app. */
export async function startPremier(
  placeId: string,
  returnUrl: string,
  /** The upgrade flow a verified claim carried here (MESITA-6467). */
  flowId?: string | null,
): Promise<Result<{ url: string }>> {
  // A refusal the place cannot take (HTTP 200, ok false) is a failure too.
  const r = await efInvoke<{ url?: string }>("business-premier-start", {
    place_id: placeId,
    tier: 1,
    return_url: returnUrl,
    ...(flowId ? { flow_id: flowId } : {}),
  });
  if (!r.ok) return fail(r);
  if (typeof r.data.url !== "string") return { ok: false, error: word("premier.label.thePurchaseDidntStart"), code: null };
  return { ok: true, data: { url: r.data.url } };
}

/** The owner turns the subscription's renewal off or back on
 *  (business-premier-renewal, MESITA-7478). Off: Premier stays until the
 *  paid days end, nothing is refunded, nothing is charged again. Only the
 *  owner whose card pays may change it (403 owner_only). */
export async function setPremierRenewal(placeId: string, renew: boolean): Promise<Result<{ subscription: PremierSubscription | null }>> {
  const r = await efInvoke<{ subscription?: PremierSubscription | null }>("business-premier-renewal", { place_id: placeId, renew });
  if (!r.ok) return fail(r);
  return { ok: true, data: { subscription: r.data.subscription ?? null } };
}
