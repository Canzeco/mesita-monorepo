// business-premier-get's read (MESITA-5448): the place's Premier level,
// its running and queued Upgrade days and its ad counts.
//
// With genesis_premier_plans on (MESITA-5733) it is also the owner's shop:
// first the caller's own open purchases at the place are settled (the same
// settle as every runner), then the read adds the current plan and its end
// date, both plans with what the server would sell now (kind, amount with
// currency, the end date after buying: the quote consumer-premier-refill-get
// answers), the no-refunds line, and with `session_id` what became of that
// Checkout. Only the owner may buy: an editor reads every plan with
// `available: false, code: "owner_only"`.
//
// With genesis_partners on too (MESITA-5763) the read says `partner_codes:
// true` and each pack carries `with_code_cents`: what a valid partner code
// would make it cost (list − code.ts partnerDiscountCents, the amount
// business-premier-start charges with a code). The read only quotes. The page shows the field only on that word and swaps
// in that amount once the typed code checks. MESITA-6554: it also answers
// `saved_code`, the place's saved code with its check now ({ code, status,
// discount_percent? } or null), for the owner or a super-admin.
//
// Each Upgrade run says where it came from (MESITA-5893): `owner` when the
// place's owner bought it, `guest` when anyone else did, `mesita` when
// Mesita gave it (an admin grant or a code). A purchase's buyer is its
// granted_by, the paying guest's id; the owner is today's live owner seat.
//
// MESITA-7478: what the owner buys here is a yearly Stripe subscription
// (premier-subscription.ts). The read adds `subscription` (the place's live
// one: status, whether it renews, the next charge, and `mine` when the
// reader's card pays it) and `subscribe` (what the Subscribe button would do
// now: available or a refusal code, the yearly price, and the first charge
// day when the place has paid days left). `packs` stays as the one-time
// year's quote, for readers that only show it.
//
// Every read carries `catalog` (MESITA-6246, Pato: "show, no buy button"):
// Premier (the one sold tier) at the list price and period a guest pays in the Mesita app
// (REFILL_PACK_*, what consumer-premier-refill-get quotes with the flag off).
// Business shows them read-only; a place is never billed (MESITA-5423).

import { premierPackCents } from "../pricing/platform-prices.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { flagOn } from "../core/flags.ts";
import { canManage, isLiveManager, type ManagerRow, type PlaceRole } from "../business/place-access.ts";
import { type Manual, MANUAL_COLUMNS, PREMIER_CURRENCY, premierRankOf, readBoostPlace } from "./boost.ts";
import { checkRefill, REFILL_PACK_CENTS, REFILL_PACK_DAYS, type RefillTier, SOLD_TIERS } from "./premier-purchase.ts";
import { isPlaceOwner, type RefillStripe, refillSeats } from "./refill-checkout.ts";
import type { SubscriptionRow } from "./premier-subscription-read.ts";
import { readSubscriptionForPage, subscribeOffer, subscriptionView } from "./premier-subscription.ts";
import { othersCheckoutOpen, type PurchaseState, quotePacks, settleOwnPurchases } from "./refill-read.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaceNoRefund } from "../wallet/checkout-copy-read.ts";
import { partnerDiscountCents } from "../partners/code.ts";
import { readSavedCodeView } from "../partners/saved-code.ts";

/** The plan running now: its tier and the end of its days, the renewals
 *  queued right behind it counted. Null when no day of the current level
 *  runs. Pure. */
export function currentPlan(
  level: 0 | 1 | 2,
  days: readonly Pick<Manual, "tier" | "starts_at" | "ends_at">[],
  nowMs: number = Date.now(),
): { tier: 1 | 2; ends_at: string } | null {
  if (level === 0) return null;
  const rows = days
    .filter((d) => d.tier === level && Date.parse(d.ends_at) > Date.parse(d.starts_at))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  let end = nowMs;
  let endIso: string | null = null;
  for (const d of rows) {
    if (Date.parse(d.starts_at) > end) break;
    if (Date.parse(d.ends_at) > end) {
      end = Date.parse(d.ends_at);
      endIso = d.ends_at;
    }
  }
  return endIso ? { tier: level, ends_at: endIso } : null;
}

/** Where one run of Upgrade days came from: `owner` (bought by the place's
 *  live owner), `guest` (bought by anyone else), `mesita` (given: an admin
 *  grant or a code). Pure. */
function upgradeOrigin(
  m: Pick<Manual, "source" | "granted_by">,
  seats: readonly ManagerRow[],
  nowMs: number = Date.now(),
): "owner" | "guest" | "mesita" {
  if (m.source !== "purchase") return "mesita";
  const by = m.granted_by ?? null;
  const owner = by !== null && seats.some((r) => r.role === "owner" && r.consumer_id === by && isLiveManager(r, nowMs));
  return owner ? "owner" : "guest";
}

/** The Business Premier page for one place; `role` is the caller's access
 *  role, `sessionId` Checkout's return. `money` is Stripe for settling; a
 *  test passes its own. */
export async function readPlacePremier(
  admin: SupabaseClient,
  placeId: string,
  role: PlaceRole,
  opts: { user?: AuthedUser; sessionId?: string | null; money?: RefillStripe } = {},
): Promise<Response> {
  const plans = await flagOn(admin, "genesis_premier_plans");

  // ── The caller's own purchases here, settled first (flag on) ────────────
  let purchase: PurchaseState | undefined;
  // MESITA-7478: the place's subscription, read from Stripe before the days
  // are read, so a year a paid invoice just added shows on this very read.
  let subscription: SubscriptionRow | null = null;
  if (plans && opts.user) {
    const money = opts.money ?? envMoney();
    const mine = await settleOwnPurchases(admin, money.stripe, opts.user.id, placeId, money.livemode, opts.sessionId ?? null);
    if (!mine.ok) return json({ ok: false, error: mine.error }, 500);
    purchase = mine.purchase;
    try {
      const sub = await readSubscriptionForPage(admin, money.stripe, placeId, money.livemode, { userId: opts.user.id, sessionId: opts.sessionId ?? null });
      subscription = sub.row;
      // Checkout's return names a subscription's session, not a purchase's.
      if (sub.purchase) purchase = sub.purchase;
    } catch (err) {
      return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  }

  const now = new Date().toISOString();
  const [placeRes, daysRes, countsRes, seatsRead] = await Promise.all([
    readBoostPlace(admin, placeId),
    admin
      .from("place_manual_premier")
      .select(MANUAL_COLUMNS)
      .eq("place_id", placeId)
      .gt("ends_at", now)
      .order("starts_at", { ascending: true })
      .limit(50),
    admin.from("premier_ad_counts").select("impressions, taps").eq("place_id", placeId).maybeSingle(),
    // Who owns the place, to tell the owner's purchases from a guest's. A
    // failed read only loses that line: every purchase reads guest.
    refillSeats(admin, placeId).catch((err: unknown) => {
      console.error(`[business-premier-get] place_members: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }),
  ]);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  if (daysRes.error) return json({ ok: false, error: `manual_read: ${daysRes.error.message}` }, 500);
  if (countsRes.error) console.error(`[business-premier-get] premier_ad_counts: ${countsRes.error.message}`);

  // Zero-length rows (ended while queued) are not days.
  const days = ((daysRes.data ?? []) as Manual[]).filter((m) => m.tier > 0 && Date.parse(m.ends_at) > Date.parse(m.starts_at));
  const upgrades = days.map((m) => ({
    tier: m.tier,
    starts_at: m.starts_at,
    ends_at: m.ends_at,
    origin: upgradeOrigin(m, seatsRead ?? []),
  }));
  const row = countsRes.data as { impressions?: number; taps?: number } | null;
  const level = premierRankOf(placeRes.place?.boost_tier ?? 0);
  const base = {
    ok: true,
    role,
    level,
    upgrades,
    ads: {
      impressions: typeof row?.impressions === "number" ? row.impressions : 0,
      taps: typeof row?.taps === "number" ? row.taps : 0,
    },
    catalog: premierCatalog(await premierPackCents(admin)),
  };
  if (!plans) return json(base);

  // ── The shop (MESITA-5733) ──────────────────────────────────────────────
  let checks, noRefund, partners;
  try {
    [checks, noRefund, partners] = await Promise.all([
      Promise.all(([1, 2] as RefillTier[]).map((t) => checkRefill(admin, placeId, t, { upgradeOk: true }))),
      // MESITA-5670: the no-refunds line; never fails.
      readPlaceNoRefund(admin),
      // A failed flag read means no code field, never a failed page.
      flagOn(admin, "genesis_partners").catch(() => false),
    ]);
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
  // The rule business-premier-start enforces: the owner (canManage).
  const mayBuy = canManage(role) && opts.user != null;
  const busy = mayBuy && (await othersCheckoutOpen(admin, placeId, (opts.money ?? envMoney()).livemode, opts.user?.id ?? null));
  const quoted = await quotePacks(admin, placeId, true, checks, mayBuy, busy);
  // The code's price is any code's: the discount is one percent for all.
  const packs = partners ? quoted.map((p) => ({ ...p, with_code_cents: p.price_cents - partnerDiscountCents(p.price_cents) })) : quoted;
  // MESITA-6554: the place's saved code, checked now for this owner; only
  // for whoever may keep it (owner, super-admin), and only with codes on.
  const savedCode = partners && canManage(role) && opts.user ? await readSavedCodeView(admin, placeId, opts.user.id) : null;
  // MESITA-7478: what this page sells is the yearly subscription, to the
  // owner's own seat (the card that pays is theirs).
  const userId = opts.user?.id ?? null;
  const subscribe = subscribeOffer({
    row: subscription,
    check: checks[0],
    owner: isPlaceOwner(seatsRead ?? [], userId),
    userId,
    busy,
    priceCents: packs[0]?.price_cents ?? REFILL_PACK_CENTS[1],
    nowMs: Date.now(),
  });

  return json({
    ...base,
    plans: true,
    partner_codes: partners,
    saved_code: savedCode,
    plan: currentPlan(level, days),
    packs,
    subscription: subscriptionView(subscription, userId),
    subscribe,
    no_refund: noRefund,
    ...(purchase === undefined ? {} : { purchase }),
  });
}

/** Premier as a guest buys it (MESITA-6696: the one sold tier): list
 *  price, period, currency. Pure. */
function premierCatalog(pack: Record<RefillTier, number> = REFILL_PACK_CENTS): Array<{ tier: RefillTier; days: number; price_cents: number; currency: string }> {
  return SOLD_TIERS.map((tier) => ({
    tier,
    days: REFILL_PACK_DAYS,
    price_cents: pack[tier],
    currency: PREMIER_CURRENCY,
  }));
}

function envMoney(): RefillStripe {
  const key = boostStripeKey();
  return { stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
}
