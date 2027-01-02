// Premier Refill purchase (MESITA-3168): a guest buys a pack of Refill days
// for any place, no owner check. One Stripe Checkout `payment` per pack
// (card only, USD), on Mesita's own account (test until Pato flips
// STRIPE_MODE and STRIPE_ALLOW_LIVE). Nothing is granted when the Checkout
// opens: once Stripe says paid, premier_refill_settle writes the days through
// premier_add_days (source purchase, request_id purchase:<id>), so a settle
// run twice adds them once. A refusal at settle (the place changed while the
// guest paid) is refunded in TEST; in live, or when the refund fails, the
// purchase waits as refund_needed for Pato to refund in Stripe (I-7).
//
// The purchase row, its settle and what Stripe says after the sale live in
// refill-purchase-rows.ts.
//
// Two kinds of purchase (MESITA-5703, behind genesis_premier_plans; off,
// every purchase is a full year as before). The server names the kind from
// the place's days; the client sends only the place and the tier:
//   new      no days running: a year from now
//   renew    Premier already runs: a year, queued behind it
// The row stores the kind, the days and the amount when it opens; settle
// trusts only a session for that amount.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CHECKOUT_TTL_SEC, PREMIER_CURRENCY } from "./boost.ts";
import { moneyLabel } from "../core/money-label.ts";
import { CHECKOUT_BRANDING, checkoutImages } from "../integrations/stripe/checkout-look.ts";
import { isUuid } from "../places/place-id.ts";
import { isAllowedReturnUrl } from "../integrations/stripe/stripe.ts";

/** Premier is the one plan (MESITA-6696). `tier` stays on the wire and on
 *  every row as its number. */
export const PREMIER_TIER = 1;

/** What a purchase is to the place (MESITA-5677 names it, MESITA-5703 sells it). */
export type RefillKind = "new" | "renew";

/** A pack is one year. A purchase keeps the days it stored when it opened.
 *  The 731-day queue cap in premier_refill_check (MESITA-5677) is a running
 *  year and one renewal per place. */
export const REFILL_PACK_DAYS = 365;
/** The seed and fallback only (MESITA-6354): the live price is Admin ›
 *  Pricing's, one for every country since MESITA-6388 (premierYearCents in
 *  _shared/pricing). TWIN of PLATFORM_PRICE_SEED. */
export const REFILL_PACK_CENTS = 200_00;

/** The plan guests read. */
export const PREMIER_LABEL = "Mesita Premier";
/** What the plan gives, in the guest's words (MESITA-6389; never a multiplier). */
export const PREMIER_PERK = "Shows up higher";

export type RefillStart = { placeId: string; returnUrl: string; flowId?: unknown };

export function parseRefillStart(body: Record<string, unknown>): { ok: true; start: RefillStart } | { ok: false; code: string; error: string } {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return { ok: false, code: "place_invalid", error: "place_id must be a Mesita place id" };
  if (Number(body.tier) !== PREMIER_TIER) return { ok: false, code: "tier_invalid", error: "tier must be 1 (Premier)" };
  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return { ok: false, code: "return_url_invalid", error: "return_url is not a Mesita address" };
  }
  return {
    ok: true,
    start: {
      placeId,
      returnUrl,
      // MESITA-6467: the upgrade flow (upgrade-funnel.ts), checked by the door.
      ...(body.flow_id !== undefined ? { flowId: body.flow_id } : {}),
    },
  };
}

// ── The check before a sale (premier_refill_check) ─────────────────────────

export type RefillCheck = {
  result: "ok" | "refused";
  code?: string;
  /** What this purchase would be (MESITA-5677); absent from older answers. */
  kind?: RefillKind;
  level: number;
  name: string | null;
  already: boolean;
  /** Premier's end date after the purchase. */
  until: string;
};

/** premier_refill_check for a year of Premier. */
export async function checkRefill(admin: SupabaseClient, placeId: string): Promise<RefillCheck> {
  const { data, error } = await admin.rpc("premier_refill_check", {
    p_place_id: placeId,
    p_tier: PREMIER_TIER,
    p_days: REFILL_PACK_DAYS,
  });
  if (error) throw new Error(`refill_check: ${error.message}`);
  return data as RefillCheck;
}

/** What one purchase charges and grants, decided by the server. */
export type RefillOffer = {
  kind: RefillKind;
  days: number;
  amount_cents: number;
  currency: string;
  /** Premier's end date after the purchase. */
  ends_at: string;
};

/** The offer for a check that passed: a year at the full price, new or
 *  queued behind the running one. `yearCents` is Admin › Pricing's price
 *  (MESITA-6354, MESITA-6388); a charge door passes the one it read strictly
 *  (MESITA-6375). Pure. */
export function refillOffer(check: RefillCheck, yearCents: number): RefillOffer {
  return {
    kind: check.kind === "renew" ? "renew" : "new",
    days: REFILL_PACK_DAYS,
    amount_cents: yearCents,
    currency: PREMIER_CURRENCY,
    ends_at: check.until,
  };
}

/** "Dec 3", in UTC. */
export function shortDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** What Checkout first shows when Premier already runs: buying keeps it
 *  there longer, it does not lift it. */
export function refillNotice(check: RefillCheck): string | undefined {
  if (check.result !== "ok" || !check.already) return undefined;
  return `This place already has ${PREMIER_LABEL}; your Upgrade keeps ${PREMIER_LABEL} until ${shortDay(check.until)}`;
}

/** What a refusal means, in the guest's words. */
export const REFILL_REFUSED: Record<string, string> = {
  not_found: "This place isn't on Mesita yet.",
  archived: "This place is closed on Mesita.",
  unlisted: "This place is hidden on Mesita right now.",
  paid_higher: "This place's own plan is already higher.",
  cap_reached: "This place has a year of Upgrades queued already.",
  in_progress: "A payment for a plan at this place is already open. Try again in a few minutes.",
  price_changed: "The price changed. Read it again before you pay.",
  stripe_unavailable: "Payments are not available right now.",
};

export function refillCheckoutParams(args: {
  /** The buyer's Stripe customer; null for the guest web's buyer with no
   *  sign-in (MESITA-6904): Checkout then names no Customer and asks the email. */
  customer: string | null;
  purchaseId: string;
  placeId: string;
  /** null: bought with no sign-in (MESITA-6904). */
  consumerId: string | null;
  placeName: string;
  returnUrl: string;
  nowSec: number;
  /** The server's offer (genesis_premier_plans on); absent, the full pack. */
  offer?: RefillOffer;
  /** MESITA-6354: a year of Premier (Admin › Pricing). */
  yearCents?: number;
  /** MESITA-7563: the place's first photo, the line's picture; else Mesita's. */
  photo?: string | null;
}): Record<string, unknown> {
  const sep = args.returnUrl.includes("?") ? "&" : "?";
  const offer = args.offer;
  const amount = offer ? offer.amount_cents : args.yearCents ?? REFILL_PACK_CENTS;
  const metadata = {
    mesita_kind: "premier_refill",
    purchase_id: args.purchaseId,
    place_id: args.placeId,
    ...(args.consumerId ? { consumer_id: args.consumerId } : {}),
    tier: String(PREMIER_TIER),
    days: String(offer ? offer.days : REFILL_PACK_DAYS),
    ...(offer ? { purchase_kind: offer.kind } : {}),
  };
  const price = moneyLabel(amount, PREMIER_CURRENCY);
  const name = offer?.kind === "renew"
    ? `Another year · ${PREMIER_LABEL} · ${PREMIER_PERK} · ${price} for one more year · ${args.placeName}`
    : `Upgrade · ${PREMIER_LABEL} · ${PREMIER_PERK} · ${price} for one year · ${args.placeName}`;
  return {
    mode: "payment",
    payment_method_types: ["card"],
    ...(args.customer ? { customer: args.customer } : {}),
    client_reference_id: args.purchaseId,
    success_url: `${args.returnUrl}${sep}refill={CHECKOUT_SESSION_ID}`,
    cancel_url: args.returnUrl,
    expires_at: args.nowSec + CHECKOUT_TTL_SEC,
    metadata,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: PREMIER_CURRENCY,
        unit_amount: amount,
        product_data: { name: name.slice(0, 250), images: checkoutImages(args.photo) },
      },
    }],
    branding_settings: CHECKOUT_BRANDING,
    payment_intent_data: { metadata },
  };
}
