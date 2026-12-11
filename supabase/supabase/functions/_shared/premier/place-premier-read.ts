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
// Every read carries `catalog` (MESITA-6246, Pato: "show, no buy button"):
// Pro and Max at the list price and period a guest pays in the Mesita app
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
import { mayBuyRefill, type RefillStripe, refillSeats } from "./refill-checkout.ts";
import { othersCheckoutOpen, type PurchaseState, quotePacks, settleOwnPurchases } from "./refill-read.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaceNoRefund } from "../wallet/money-config.ts";
import { partnerDiscountCents } from "../partners/code.ts";
import { readSavedCodeView } from "../partners/saved-code.ts";
import { type OwnerView, readOwnerSubscription } from "./subscription-manage.ts";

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
export function upgradeOrigin(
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
  if (plans && opts.user) {
    const money = opts.money ?? envMoney();
    const mine = await settleOwnPurchases(admin, money.stripe, opts.user.id, placeId, money.livemode, opts.sessionId ?? null);
    if (!mine.ok) return json({ ok: false, error: mine.error }, 500);
    purchase = mine.purchase;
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
    // MESITA-6473: with premier_subscriptions on, the place's live
    // subscription as its owner sees it (null for none); off, nothing added.
    ...(await subscriptionFields(admin, placeId, opts.user?.id ?? null, seatsRead)),
  };
  if (!plans) return json(base);

  // ── The shop (MESITA-5733) ──────────────────────────────────────────────
  let checks, seats, noRefund, partners;
  try {
    [checks, seats, noRefund, partners] = await Promise.all([
      Promise.all(([1, 2] as RefillTier[]).map((t) => checkRefill(admin, placeId, t, { upgradeOk: true }))),
      // The shop never sells on a seat list nobody could read.
      seatsRead ?? refillSeats(admin, placeId),
      // MESITA-5670: the no-refunds line; never fails.
      readPlaceNoRefund(admin),
      // A failed flag read means no code field, never a failed page.
      flagOn(admin, "genesis_partners").catch(() => false),
    ]);
  } catch (err) {
    return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
  }
  // The rule business-premier-start enforces: the owner (canManage), and
  // only where consumer-premier-refill-start would sell to them too.
  const mayBuy = canManage(role) && opts.user != null && mayBuyRefill(seats, opts.user.id);
  const busy = mayBuy && (await othersCheckoutOpen(admin, placeId, (opts.money ?? envMoney()).livemode, opts.user?.id ?? null));
  const quoted = await quotePacks(admin, placeId, true, checks, mayBuy, busy);
  // The code's price is any code's: the discount is one percent for all.
  const packs = partners ? quoted.map((p) => ({ ...p, with_code_cents: p.price_cents - partnerDiscountCents(p.price_cents) })) : quoted;
  // MESITA-6554: the place's saved code, checked now for this owner; only
  // for whoever may keep it (owner, super-admin), and only with codes on.
  const savedCode = partners && canManage(role) && opts.user ? await readSavedCodeView(admin, placeId, opts.user.id) : null;

  return json({
    ...base,
    plans: true,
    partner_codes: partners,
    saved_code: savedCode,
    plan: currentPlan(level, days),
    packs,
    no_refund: noRefund,
    ...(purchase === undefined ? {} : { purchase }),
  });
}

/** Premier as a guest buys it (MESITA-6696: the one sold tier): list
 *  price, period, currency. Pure. */
export function premierCatalog(pack: Record<RefillTier, number> = REFILL_PACK_CENTS): Array<{ tier: RefillTier; days: number; price_cents: number; currency: string }> {
  return SOLD_TIERS.map((tier) => ({
    tier,
    days: REFILL_PACK_DAYS,
    price_cents: pack[tier],
    currency: PREMIER_CURRENCY,
  }));
}

/** `subscriptions: true` and `subscription` while premier_subscriptions is
 *  on; nothing while off, so the read is the one from before. A failed read
 *  of the row is a failed page, never a missing subscription. */
async function subscriptionFields(
  admin: SupabaseClient,
  placeId: string,
  viewerId: string | null,
  seats: ManagerRow[] | null,
): Promise<{ subscriptions?: true; subscription?: OwnerView | null }> {
  if (!(await flagOn(admin, "premier_subscriptions"))) return {};
  const live = seats ?? await refillSeats(admin, placeId);
  return { subscriptions: true, subscription: await readOwnerSubscription(admin, placeId, viewerId, live) };
}

function envMoney(): RefillStripe {
  const key = boostStripeKey();
  return { stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
}
