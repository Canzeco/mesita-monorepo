"use server";

// The place's Premier page: its read, partner codes, Checkout, the
// renewal toggle, Pro → Max and the card portal.
// Server actions over business-* Edge Functions; the shared core is
// lib/api/core.ts.

import { type Result, fail } from "@/lib/api/core";
import { efInvoke } from "@/lib/supabase-ef";
import type { RefillOrigin } from "@/lib/premier-origin";
import type { SeatRole } from "@/lib/roles";

// ── Premier ─────────────────────────────────────────────────────────────

/** One run of guest Upgrade days, running or queued (MESITA-5423: a place
 *  never buys a plan; guests upgrade it, or Mesita gives it days). */
export type PremierUpgrade = { tier: number; starts_at: string; ends_at: string; origin: RefillOrigin };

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

/** A place's saved partner code (business-premier-get, MESITA-6554): the
 *  code, and its check now for this owner (ok, or why it no longer works). */
export type SavedPartnerCode = {
  code: string;
  status: "ok" | "not_found" | "expired" | "own_code";
  discount_percent?: number;
};

/** What became of the Checkout the owner just came back from. */
export type PremierPurchase = { status: string; line: string; tier: number; ends_at: string | null };

/** The owner's shop, present only with genesis_premier_plans on (MESITA-5749). */
export type PremierShop = {
  /** The plan running now and the end of its days, renewals counted; null for none. */
  plan: { tier: 1 | 2; ends_at: string } | null;
  packs: PremierPack[];
  /** The configured no-refunds line. */
  no_refund: { en: string; es: string } | null;
  /** genesis_partners is on: the page shows the Partner code field (MESITA-5763). */
  partner_codes: boolean;
  /** The place's saved partner code with its check now (MESITA-6554): the
   *  starts apply it by themselves while it is ok. Null for none. */
  saved_code: SavedPartnerCode | null;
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
  /** premier_subscriptions is on (MESITA-6473): the page shows the
   *  subscription and its Subscribe buttons instead of the packs. */
  subscriptions: boolean;
  /** The place's live subscription; null for none (or the flag off). */
  subscription: PremierSubscription | null;
};

/** The place's yearly Premier subscription as its owner sees it
 *  (business-premier-get, MESITA-6473). Every field is the server's. */
export type PremierSubscription = {
  id: string;
  tier: 1 | 2;
  status: "active" | "past_due";
  /** Renewal on. */
  renews: boolean;
  /** The renewal date, or the last day when renewal is off. */
  period_end: string | null;
  price_cents: number;
  currency: string;
  payer: "you" | "guest";
  can_toggle: boolean;
  can_turn_on: boolean;
  upgrade: "available" | "past_due" | null;
};

export type PremierCatalogLine = { tier: 1 | 2; days: number; price_cents: number; currency: string };

type PremierRead = Omit<PlacePremier, "shop" | "catalog" | "subscriptions" | "subscription"> & {
  subscriptions?: boolean;
  subscription?: PremierSubscription | null;
  catalog?: PremierCatalogLine[];
  plans?: boolean;
  plan?: PremierShop["plan"];
  packs?: PremierPack[];
  no_refund?: PremierShop["no_refund"];
  partner_codes?: boolean;
  saved_code?: SavedPartnerCode | null;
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
      partner_codes: d.partner_codes === true,
      saved_code: d.partner_codes === true && d.saved_code && typeof d.saved_code.code === "string" ? d.saved_code : null,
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
      subscriptions: d.subscriptions === true,
      subscription: d.subscriptions === true && d.subscription ? d.subscription : null,
    },
  };
}

/** A typed partner code, checked for this place (business-partner-code-check,
 *  MESITA-5716): ok with the code as stored, or a failure whose `code` is
 *  not_found | expired | own_code | limit and whose `error` is the sentence
 *  to print ("This code doesn't exist", …). MESITA-6554: a code that checks
 *  ok is saved for the place (`saved` says whether keeping it worked). */
export async function checkPartnerCode(
  placeId: string,
  code: string,
): Promise<Result<{ code: string; discountPercent: number; saved: boolean }>> {
  const r = await efInvoke<{ partner_code?: string; discount_percent?: number; saved?: boolean }>("business-partner-code-check", {
    code,
    place_id: placeId,
    save: true,
  });
  if (!r.ok) return fail(r);
  const { partner_code: stored, discount_percent: percent } = r.data;
  if (typeof stored !== "string" || typeof percent !== "number") {
    return { ok: false, error: "The code could not be checked", code: "code_unreadable" };
  }
  return { ok: true, data: { code: stored, discountPercent: percent, saved: r.data.saved === true } };
}

/** Removes the place's saved partner code (business-partner-code-check with
 *  `remove`, MESITA-6554): future checkouts are at the list price; nothing
 *  already paid changes. */
export async function removeSavedPartnerCode(placeId: string): Promise<Result<{ removed: true }>> {
  const r = await efInvoke<{ removed?: boolean }>("business-partner-code-check", { place_id: placeId, remove: true });
  if (!r.ok) return fail(r);
  return { ok: true, data: { removed: true } };
}

/** The owner buys, upgrades or renews the plan (business-premier-start,
 *  MESITA-5733): the server names the purchase and its amount and answers
 *  the Stripe Checkout url. `returnUrl` is this place's Premier page. An
 *  editor is refused 403 owner_only. `partnerCode` (MESITA-5763) is checked
 *  again there; a refused code opens no Checkout. */
export async function startPremier(
  placeId: string,
  tier: 1 | 2,
  returnUrl: string,
  partnerCode?: string | null,
  /** The upgrade flow a verified claim carried here (MESITA-6467). */
  flowId?: string | null,
): Promise<Result<{ url: string }>> {
  // A refusal the place cannot take (HTTP 200, ok false) is a failure too.
  const r = await efInvoke<{ url?: string }>("business-premier-start", {
    place_id: placeId,
    tier,
    return_url: returnUrl,
    ...(partnerCode ? { partner_code: partnerCode } : {}),
    ...(flowId ? { flow_id: flowId } : {}),
  });
  if (!r.ok) return fail(r);
  if (typeof r.data.url !== "string") return { ok: false, error: "The purchase didn't start.", code: null };
  return { ok: true, data: { url: r.data.url } };
}

/** The renewal toggle (business-premier-renewal, MESITA-6468; the card is
 *  MESITA-6473's): the place's owner, or the payer while nobody owns it;
 *  back on only for the card that is the caller's own (403 not_payer). */
export async function setPremierRenewal(placeId: string, renew: boolean): Promise<Result<{ renews: boolean }>> {
  const r = await efInvoke<{ renews?: boolean }>("business-premier-renewal", { place_id: placeId, action: renew ? "renewal_on" : "renewal_off" });
  if (!r.ok) return fail(r);
  return { ok: true, data: { renews: r.data.renews === true } };
}

/** Pro → Max on the running subscription (business-premier-start with tier
 *  2, MESITA-6473): prorated at once, or `url` the invoice to pay when Stripe
 *  holds the change. The tier changes when Stripe confirms. */
export async function upgradePremierToMax(
  placeId: string,
  returnUrl: string,
): Promise<Result<{ upgraded: boolean; pending: boolean; url: string | null }>> {
  const r = await efInvoke<{ upgraded?: boolean; pending?: boolean; url?: string }>("business-premier-start", {
    place_id: placeId,
    tier: 2,
    return_url: returnUrl,
  });
  if (!r.ok) return fail(r);
  return { ok: true, data: { upgraded: r.data.upgraded === true, pending: r.data.pending === true, url: typeof r.data.url === "string" ? r.data.url : null } };
}

/** Stripe's Customer Portal for the caller's own card and invoices
 *  (business-premier-portal-start, MESITA-6473). */
export async function openPremierPortal(returnUrl: string): Promise<Result<{ url: string }>> {
  const r = await efInvoke<{ url?: string }>("business-premier-portal-start", { return_url: returnUrl });
  if (!r.ok) return fail(r);
  if (typeof r.data.url !== "string") return { ok: false, error: "The card page didn't open.", code: null };
  return { ok: true, data: { url: r.data.url } };
}
