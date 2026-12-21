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
// Three runners settle one purchase through settleRefillPurchase: Stripe's
// webhook on Mesita's own account (webhook-stripe-platform-event,
// MESITA-5672), consumer-premier-refill-get on Checkout's return, and
// cron-premier-sync for what neither reached. A refund or a dispute made in
// Stripe stamps the row (stampRefillPurchase); the days stay as they are.
// A granted purchase paid with a partner code records the partner's
// commission (MESITA-5768, _shared/partners/commission.ts).
//
// Three kinds of purchase (MESITA-5703, behind genesis_premier_plans; off,
// every purchase is a full pack as before). The server names the kind from
// the place's days; the client sends only the place and the tier:
//   new      no days of the plan: the full pack, a year from now
//   renew    the same plan already runs: the full pack, queued behind it
//   upgrade  Pro days left and Max asked: the difference for the Pro time
//            left (premier_upgrade_quote), the end date does not move
// Pro while Max runs is refused `downgrade`. The row stores the kind, the
// days and the quoted amount when it opens; settle trusts only a session for
// that amount, and premier_refill_settle applies an upgrade through
// premier_upgrade_apply (refused quote_stale or no_pro when the place
// changed meanwhile, then refunded like any refusal).

import { premierPackCents } from "../pricing/platform-prices.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CHECKOUT_TTL_SEC, PREMIER_CURRENCY } from "./boost.ts";
import { moneyLabel } from "../core/money-label.ts";
import { CHECKOUT_BRANDING, checkoutImages } from "../integrations/stripe/checkout-look.ts";
import { readCheckoutSession } from "../wallet/checkout-session.ts";
import { isUuid } from "../places/place-id.ts";
import { isAllowedReturnUrl, type StripeCall } from "../integrations/stripe/stripe.ts";
import { commissionStep } from "../partners/commission.ts";
import { fromRefillPurchase } from "../partners/commission-rules.ts";

export type RefillTier = 1 | 2;

/** What a purchase is to the place (MESITA-5677 names it, MESITA-5703 sells it). */
export type RefillKind = "new" | "upgrade" | "renew";

/** One pack per tier: one year at the plan's own price, US$99 and US$999
 *  (Pato, MESITA-3919: "please mention 99 and 999 usd"; 100 / 1,000 USD from
 *  MESITA-3386, 90 days at 30 / 300 from MESITA-3203 before that). The
 *  yearly-only Subscription is the same 99 / 999 (MESITA-3285, boost.ts), so a
 *  pack never undercuts subscribing.
 *  A purchase keeps the days it stored when it opened. A price change is a
 *  PR. The 731-day queue cap in premier_refill_check (MESITA-5677) is a
 *  running year and one renewal per place. With genesis_premier_plans off
 *  this door does not pass p_upgrade_ok, so Max over Pro is refused
 *  upgrade_needed; on, it sells the upgrade for the difference
 *  (MESITA-5703). */
export const REFILL_PACK_DAYS = 365;
/** The seed and fallback only (MESITA-6354): the live prices are Admin ›
 *  Pricing's, one for every country since MESITA-6388 (premierPackCents in
 *  _shared/pricing). TWIN of PLATFORM_PRICE_SEED. */
export const REFILL_PACK_CENTS: Record<RefillTier, number> = { 1: 200_00, 2: 1_000_00 };

/** MESITA-6696 (Pato, 2026-12-11): Premier is one plan, Free and Premier.
 *  Tier 1 is Premier, the only tier any door sells; tier 2 (Max) is retired:
 *  every start refuses it (`tier_retired`), and a place that still holds Max
 *  days keeps them until they run out. Max may come back: put 2 here. */
export const SOLD_TIERS: readonly RefillTier[] = [1];
export const isSoldTier = (tier: number): tier is RefillTier => (SOLD_TIERS as readonly number[]).includes(tier);

/** The plan guests read: tier 1 is Mesita Premier (Mesita Pro until
 *  MESITA-6696); tier 2, Mesita Max, is only read on rows bought before. */
export const refillLabel = (tier: number): string => (tier === 2 ? "Mesita Max" : "Mesita Premier");
/** What the plan gives, in the guest's words (MESITA-6389: Pro shows up higher, Max highest; never a multiplier). */
export const refillPerk = (tier: number): string => (tier === 2 ? "Shows up highest" : "Shows up higher");

/** `partnerCode` is the body's `partner_code`, unchecked (MESITA-5752).
 *  `priceKey` is the body's `price_key`, unchecked: the subscription start
 *  refuses anything but "default" (MESITA-6462, price_key_not_default). */
export type RefillStart = { placeId: string; tier: RefillTier; returnUrl: string; partnerCode?: unknown; priceKey?: unknown; flowId?: unknown };

export function parseRefillStart(body: Record<string, unknown>): { ok: true; start: RefillStart } | { ok: false; code: string; error: string } {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return { ok: false, code: "place_invalid", error: "place_id must be a Mesita place id" };
  const tier = Number(body.tier);
  if (tier !== 1 && tier !== 2) return { ok: false, code: "tier_invalid", error: "tier must be 1 (Premier)" };
  if (!isSoldTier(tier)) return { ok: false, code: "tier_retired", error: "Premier is the one plan; Max is not sold" };
  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return { ok: false, code: "return_url_invalid", error: "return_url is not a Mesita address" };
  }
  return {
    ok: true,
    start: {
      placeId,
      tier,
      returnUrl,
      ...(body.partner_code !== undefined ? { partnerCode: body.partner_code } : {}),
      ...(body.price_key !== undefined ? { priceKey: body.price_key } : {}),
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
  /** The bought tier's end date after the purchase: a pack's new end, or an
   *  upgrade's unchanged Pro end. */
  until: string;
};

/** premier_refill_check. `upgradeOk` (genesis_premier_plans on): this door
 *  sells Pro to Max as an upgrade, so the check passes it instead of
 *  refusing upgrade_needed. Off, the call is the one from before. */
export async function checkRefill(
  admin: SupabaseClient,
  placeId: string,
  tier: RefillTier,
  opts: { upgradeOk?: boolean } = {},
): Promise<RefillCheck> {
  const { data, error } = await admin.rpc("premier_refill_check", {
    p_place_id: placeId,
    p_tier: tier,
    p_days: REFILL_PACK_DAYS,
    ...(opts.upgradeOk ? { p_upgrade_ok: true } : {}),
  });
  if (error) throw new Error(`refill_check: ${error.message}`);
  return data as RefillCheck;
}

/** What one purchase charges and grants, decided by the server. */
export type RefillOffer = {
  kind: RefillKind;
  tier: RefillTier;
  /** A pack's days, or for an upgrade the Pro days it turns into Max. */
  days: number;
  amount_cents: number;
  currency: string;
  /** The bought tier's end date after the purchase. */
  ends_at: string;
};

/** The pack as today: a year at the full price (the flag-off sale). */
function packOffer(tier: RefillTier, check: RefillCheck, pack: Record<RefillTier, number> = REFILL_PACK_CENTS): RefillOffer {
  return {
    kind: check.kind === "renew" ? "renew" : "new",
    tier,
    days: REFILL_PACK_DAYS,
    amount_cents: pack[tier],
    currency: PREMIER_CURRENCY,
    ends_at: check.until,
  };
}

/** The offer for a check that passed with p_upgrade_ok: a new or renewed
 *  pack at the full price, or Pro to Max for premier_upgrade_quote's amount
 *  over the Pro days left. A refusal from the quote (the Pro days ran out
 *  between the two reads) is answered as the refusal. */
export async function refillOffer(
  admin: SupabaseClient,
  placeId: string,
  tier: RefillTier,
  check: RefillCheck,
  packIn?: Record<1 | 2, number>,
): Promise<{ ok: true; offer: RefillOffer } | { ok: false; code: string }> {
  // MESITA-6354/6388: Admin › Pricing's prices, one in every country. A
  // charge door passes the pack it read strictly (MESITA-6375); a door that
  // shows reads it here.
  const pack = packIn ?? await premierPackCents(admin);
  if (check.kind !== "upgrade") return { ok: true, offer: packOffer(tier, check, pack) };
  const { data, error } = await admin.rpc("premier_upgrade_quote", {
    p_place_id: placeId,
    p_pro_cents: pack[1],
    p_max_cents: pack[2],
  });
  if (error) throw new Error(`upgrade_quote: ${error.message}`);
  const q = (data ?? {}) as { result?: string; code?: string; days_left?: number; ends_at?: string; amount_cents?: number };
  if (q.result !== "ok" || !q.days_left || !q.amount_cents || !q.ends_at) return { ok: false, code: q.code ?? "no_pro" };
  return {
    ok: true,
    offer: { kind: "upgrade", tier: 2, days: q.days_left, amount_cents: q.amount_cents, currency: PREMIER_CURRENCY, ends_at: q.ends_at },
  };
}

/** "Dec 3", in UTC. */
export function shortDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** What Checkout first shows when the place already runs at or above the
 *  pack's tier: buying keeps it there longer, it does not lift it. */
export function refillNotice(check: RefillCheck, tier: RefillTier): string | undefined {
  if (check.result !== "ok" || !check.already) return undefined;
  return `This place already has ${refillLabel(check.level)}; your Upgrade keeps ${refillLabel(tier)} until ${shortDay(check.until)}`;
}

/** What a refusal means, in the guest's words. */
export const REFILL_REFUSED: Record<string, string> = {
  not_found: "This place isn't on Mesita yet.",
  archived: "This place is closed on Mesita.",
  unlisted: "This place is hidden on Mesita right now.",
  paid_higher: "This place's own plan is already higher.",
  cap_reached: "This place has a year of Upgrades queued already.",
  downgrade: "This place has Mesita Max running; Mesita Pro can't replace it.",
  upgrade_needed: "This place has Mesita Pro running; moving it to Mesita Max isn't open yet.",
  no_pro: "This place's Mesita Pro has ended; reload to see the plans.",
  in_progress: "A payment for a plan at this place is already open. Try again in a few minutes.",
  stripe_unavailable: "Payments are not available right now.",
};

/** What Checkout first shows for an upgrade: the same end date, the difference. */
export function upgradeNotice(offer: RefillOffer): string | undefined {
  if (offer.kind !== "upgrade") return undefined;
  return `Mesita Pro becomes Mesita Max until ${shortDay(offer.ends_at)}; you pay only the difference`;
}

export function refillCheckoutParams(args: {
  /** The buyer's Stripe customer; null for the guest web's buyer with no
   *  sign-in (MESITA-6904): Checkout then names no Customer and asks the email. */
  customer: string | null;
  purchaseId: string;
  placeId: string;
  /** null: bought with no sign-in (MESITA-6904). */
  consumerId: string | null;
  tier: RefillTier;
  placeName: string;
  returnUrl: string;
  nowSec: number;
  /** The server's offer (genesis_premier_plans on); absent, the full pack. */
  offer?: RefillOffer;
  /** MESITA-6354: the place's Pro and Max prices (Admin › Pricing). */
  packCents?: Record<RefillTier, number>;
  /** MESITA-5752: a partner code's price; Stripe charges its charge_cents. */
  price?: { partner_code: string | null; charge_cents: number };
  /** MESITA-7563: the place's first photo, the line's picture; else Mesita's. */
  photo?: string | null;
}): Record<string, unknown> {
  const sep = args.returnUrl.includes("?") ? "&" : "?";
  const offer = args.offer;
  const code = args.price?.partner_code ?? null;
  const amount = code && args.price ? args.price.charge_cents : offer ? offer.amount_cents : (args.packCents ?? REFILL_PACK_CENTS)[args.tier];
  const metadata = {
    mesita_kind: "premier_refill",
    purchase_id: args.purchaseId,
    place_id: args.placeId,
    ...(args.consumerId ? { consumer_id: args.consumerId } : {}),
    tier: String(args.tier),
    days: String(offer ? offer.days : REFILL_PACK_DAYS),
    ...(offer ? { purchase_kind: offer.kind } : {}),
    ...(code ? { partner_code: code } : {}),
  };
  const price = moneyLabel(amount, PREMIER_CURRENCY);
  const name = offer?.kind === "upgrade"
    ? `Upgrade · Mesita Pro to Mesita Max · ${refillPerk(2)} · ${price} until ${shortDay(offer.ends_at)} · ${args.placeName}`
    : offer?.kind === "renew"
    ? `Another year · ${refillLabel(args.tier)} · ${refillPerk(args.tier)} · ${price} for one more year · ${args.placeName}`
    : `Upgrade · ${refillLabel(args.tier)} · ${refillPerk(args.tier)} · ${price} for one year · ${args.placeName}`;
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

// ── Settling ───────────────────────────────────────────────────────────────

export type PurchaseStatus = "open" | "expired" | "paid" | "granted" | "refunded" | "refund_needed" | "disputed";

export type RefillPurchase = {
  id: string;
  place_id: string;
  tier: number;
  amount_cents: number;
  currency: string;
  livemode: boolean;
  status: PurchaseStatus;
  stripe_checkout_session_id: string | null;
  stripe_payment_intent_id: string | null;
  refusal_code: string | null;
  ends_at: string | null;
  created_at: string;
  /** MESITA-5752: the partner code paid with; then amount_cents = list − discount. */
  partner_code?: string | null;
  list_amount_cents?: number | null;
  discount_cents?: number;
};

export const PURCHASE_COLUMNS =
  "id, place_id, tier, amount_cents, currency, livemode, status, stripe_checkout_session_id, stripe_payment_intent_id, refusal_code, ends_at, created_at, partner_code, list_amount_cents, discount_cents";

/** One line per status, for the guest. */
export function purchaseLine(p: { status: PurchaseStatus; tier: number; ends_at: string | null }): string {
  switch (p.status) {
    case "open":
      return "Waiting for payment";
    case "expired":
      return "Checkout expired, nothing charged";
    case "paid":
      return "Paid — the Upgrade is being added";
    case "granted":
      return p.ends_at ? `Added: ${refillLabel(p.tier)} until ${shortDay(p.ends_at)}` : `Added: ${refillLabel(p.tier)}`;
    case "refunded":
      return "Refunded";
    case "refund_needed":
      return "Paid — we will refund you";
    case "disputed":
      return "Payment disputed";
  }
}

export const refundKey = (purchaseId: string) => `refill-refund-${purchaseId}`;

/** Settles one open or paid purchase against Stripe and answers its status
 *  after. Idempotent: each status moves only from the one before it
 *  (conditional updates), the days are written once (replay key), and a
 *  refund carries one Idempotency-Key per purchase. premier_refill_settle
 *  reads the row's kind: an upgrade goes through premier_upgrade_apply, a
 *  new or renewed pack through premier_add_days, both keyed purchase:<id>.
 *  The session must carry the amount the row stored, the quote included. */
export async function settleRefillPurchase(
  admin: SupabaseClient,
  stripe: StripeCall,
  purchase: RefillPurchase,
  nowMs: number,
): Promise<PurchaseStatus> {
  if (purchase.status !== "open" && purchase.status !== "paid") return purchase.status;
  let paymentIntent = purchase.stripe_payment_intent_id;

  if (purchase.status === "open") {
    const sessionId = purchase.stripe_checkout_session_id;
    if (!sessionId) {
      // No session was ever stored: nothing can be paid. Past the Checkout
      // window it is closed so it stops being read.
      if (nowMs - Date.parse(purchase.created_at) > CHECKOUT_TTL_SEC * 1000) {
        return await expire(admin, purchase.id) ? "expired" : "open";
      }
      return "open";
    }
    // A discounted row must add up: the list less the discount is what it
    // stored, and the session must charge exactly that (MESITA-5752).
    if (
      purchase.partner_code &&
      (purchase.list_amount_cents == null || purchase.list_amount_cents - (purchase.discount_cents ?? 0) !== purchase.amount_cents)
    ) {
      console.error("[premier-refill] session_mismatch", JSON.stringify({ purchase_id: purchase.id, why: "discount" }));
      return "open"; // an internal inconsistency is no Stripe verdict: never closed, the session may be paid
    }
    const verdict = await readCheckoutSession(stripe, sessionId, purchase.id, {
      amountCents: purchase.amount_cents,
      currency: purchase.currency,
      livemode: purchase.livemode,
    });
    if (verdict.kind === "mismatch") {
      console.error("[premier-refill] session_mismatch", JSON.stringify({ purchase_id: purchase.id, session_id: sessionId }));
      return await closeStaleMismatch(admin, stripe, purchase, sessionId, nowMs);
    }
    if (verdict.kind === "pending") return "open";
    if (verdict.kind === "expired") return await expire(admin, purchase.id) ? "expired" : "open";
    paymentIntent = verdict.paymentIntent;
  }

  const { data, error } = await admin.rpc("premier_refill_settle", {
    p_purchase_id: purchase.id,
    p_payment_intent: paymentIntent,
  });
  if (error) throw new Error(`refill_settle: ${error.message}`);
  const res = (data ?? {}) as { outcome?: string; code?: string };
  console.log(JSON.stringify({ purchase_id: purchase.id, place: purchase.place_id, tier: purchase.tier, outcome: res.outcome, code: res.code ?? null }));
  if (res.outcome === "granted") {
    // MESITA-5768: a purchase paid with a partner code owes its partner the
    // commission (never throws; the cron retries).
    if (purchase.partner_code) {
      await commissionStep(admin, stripe, fromRefillPurchase({ ...purchase, stripe_payment_intent_id: paymentIntent, status: "granted" }));
    }
    return "granted";
  }
  if (res.outcome !== "refused") return (res.outcome as PurchaseStatus) ?? "paid";

  // Refused at settle: the guest paid for days the place can't take.
  if (purchase.livemode || !paymentIntent) {
    return await moveFromPaid(admin, purchase.id, "refund_needed");
  }
  try {
    await stripe(
      "POST",
      "refunds",
      { payment_intent: paymentIntent, metadata: { mesita_kind: "premier_refill", purchase_id: purchase.id } },
      { idempotencyKey: refundKey(purchase.id) },
    );
  } catch (err) {
    console.error("[premier-refill] refund_failed", JSON.stringify({ purchase_id: purchase.id, error: String(err) }));
    return await moveFromPaid(admin, purchase.id, "refund_needed");
  }
  return await moveFromPaid(admin, purchase.id, "refunded");
}

// ── What Stripe says after the sale (MESITA-5672) ──────────────────────────

/** One purchase by its id, or by the PaymentIntent that paid it. */
export async function readRefillPurchase(
  admin: SupabaseClient,
  by: { id: string } | { paymentIntent: string },
): Promise<RefillPurchase | null> {
  const q = admin.from("premier_refill_purchases").select(PURCHASE_COLUMNS);
  const { data, error } = await ("id" in by ? q.eq("id", by.id) : q.eq("stripe_payment_intent_id", by.paymentIntent)).maybeSingle();
  if (error) throw new Error(`refill_read: ${error.message}`);
  return (data as RefillPurchase | null) ?? null;
}

/** Why a row reads refunded when Stripe, not a refusal at settle, said so. */
const REFUNDED_IN_STRIPE = "refunded_in_stripe";

/** The statuses a refund or a dispute made in Stripe may stamp over: the
 *  money was charged. An open row is not settled yet (the caller retries);
 *  expired never charged. A dispute also lands on a refunded row. */
export const REFILL_STAMP_FROM: Record<"refunded" | "disputed", readonly PurchaseStatus[]> = {
  refunded: ["paid", "granted", "refund_needed"],
  disputed: ["paid", "granted", "refund_needed", "refunded"],
};

/** `purchase.status` → refunded | disputed, one conditional UPDATE; false
 *  when the row had moved. A refunded row needs a refusal_code (the table's
 *  check): the one a refusal left is kept, else REFUNDED_IN_STRIPE. The days
 *  a granted pack wrote are not taken back here. */
export async function stampRefillPurchase(
  admin: SupabaseClient,
  purchase: Pick<RefillPurchase, "id" | "status" | "refusal_code">,
  to: "refunded" | "disputed",
): Promise<boolean> {
  const patch: Record<string, unknown> = { status: to, updated_at: new Date().toISOString() };
  if (to === "refunded" && !purchase.refusal_code) patch.refusal_code = REFUNDED_IN_STRIPE;
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update(patch)
    .eq("id", purchase.id)
    .eq("status", purchase.status)
    .select("id");
  if (error) throw new Error(`refill_${to}: ${error.message}`);
  return (data ?? []).length > 0;
}

/** A new refill purchase row; answers its id. */
export async function insertRefillPurchase(admin: SupabaseClient, row: Record<string, unknown>) {
  return await admin
    .from("premier_refill_purchases")
    .insert(row)
    .select("id")
    .single();
}

/** Stores the Checkout session the purchase settles through, only while the
 *  purchase is still open. `written` false means another start expired the
 *  row meanwhile: the session must not be handed out, since a payment on an
 *  expired purchase is never granted. */
export async function setRefillSession(admin: SupabaseClient, id: string, sessionId: string) {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update({ stripe_checkout_session_id: sessionId, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  return { error, written: Array.isArray(data) && data.length > 0 };
}

/** open → expired when the Checkout never opened (the start door's fallback). */
export async function expireOpenRefill(admin: SupabaseClient, id: string) {
  return await admin.from("premier_refill_purchases").update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("id", id).eq("status", "open");
}

/** A row whose session does not add up is never credited. Within the Checkout
 *  window it stays open (the read repeats). Past it the row ends as expired
 *  only when Stripe reports the session unpaid: a mismatched session that was
 *  paid stays open, so the money never loses its signal (MESITA-6187). */
async function closeStaleMismatch(
  admin: SupabaseClient,
  stripe: StripeCall,
  purchase: RefillPurchase,
  sessionId: string,
  nowMs: number,
): Promise<PurchaseStatus> {
  if (nowMs - Date.parse(purchase.created_at) <= CHECKOUT_TTL_SEC * 1000) return "open";
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.payment_status !== "unpaid") return "open";
  return await expire(admin, purchase.id) ? "expired" : "open";
}

async function expire(admin: SupabaseClient, id: string): Promise<boolean> {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update({ status: "expired", updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  if (error) throw new Error(`refill_expire: ${error.message}`);
  return (data ?? []).length > 0;
}

/** paid → `to`, only from paid; answers the status the row holds after. */
async function moveFromPaid(admin: SupabaseClient, id: string, to: "refunded" | "refund_needed"): Promise<PurchaseStatus> {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .update({ status: to, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "paid")
    .select("status");
  if (error) throw new Error(`refill_${to}: ${error.message}`);
  if ((data ?? []).length > 0) return to;
  const { data: now, error: readErr } = await admin
    .from("premier_refill_purchases")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (readErr) throw new Error(`refill_read: ${readErr.message}`);
  return ((now as { status?: PurchaseStatus } | null)?.status) ?? to;
}
