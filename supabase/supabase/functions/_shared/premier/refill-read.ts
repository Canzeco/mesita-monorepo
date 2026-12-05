// consumer-premier-refill-get's work past the door and the body read
// (MESITA-5448): a place's Premier for the Premier tab, after settling the
// signed-in guest's own open purchases on it.
//
// With genesis_premier_plans on (MESITA-5703) each pack also says what the
// server would sell: its kind (new, upgrade, renew), the amount it would
// charge (an upgrade's quote for the difference) and the end date after it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { mayBuyRefill, refillSeats } from "./refill-checkout.ts";
import {
  checkRefill,
  PURCHASE_COLUMNS,
  purchaseLine,
  REFILL_PACK_CENTS,
  REFILL_PACK_DAYS,
  type RefillCheck,
  type RefillOffer,
  refillOffer,
  type RefillPurchase,
  refillNotice,
  type RefillTier,
  settleRefillPurchase,
  upgradeNotice,
} from "./premier-purchase.ts";
import { flagOn } from "../core/flags.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaceNoRefund } from "../wallet/money-config.ts";

/** The Premier tab's answer; `user` is null for a signed-out read. */
export async function readRefill(
  ctx: { admin: SupabaseClient; user: AuthedUser | null },
  input: { placeId: string; sessionId: string | null },
): Promise<Response> {
  const { admin, user } = ctx;
  const { placeId, sessionId } = input;

  const livemode = boostLivemode();
  const plans = await flagOn(admin, "genesis_premier_plans");

  // ── The guest's own purchases here, settled first ───────────────────────
  let purchase: { status: string; line: string; tier: number; ends_at: string | null } | null | undefined;
  if (user) {
    const { data: mine, error: mineErr } = await admin
      .from("premier_refill_purchases")
      .select(PURCHASE_COLUMNS)
      .eq("consumer_id", user.id)
      .eq("place_id", placeId)
      .eq("livemode", livemode)
      .in("status", ["open", "paid"])
      .order("created_at", { ascending: true })
      .limit(5);
    if (mineErr) return json({ ok: false, error: `purchases: ${mineErr.message}` }, 500);
    const key = boostStripeKey();
    if (key && (mine ?? []).length > 0) {
      const stripe = stripeClient(key);
      const now = Date.now();
      for (const p of (mine ?? []) as RefillPurchase[]) {
        try {
          await settleRefillPurchase(admin, stripe, p, now);
        } catch (err) {
          // The guest sees the purchase as it stands; the next read or the
          // cron sweep settles it.
          console.error("[consumer-premier-refill-get] settle", p.id, String(err));
        }
      }
    }
    if (sessionId) {
      const { data: back, error: backErr } = await admin
        .from("premier_refill_purchases")
        .select(PURCHASE_COLUMNS)
        .eq("consumer_id", user.id)
        .eq("place_id", placeId)
        .eq("stripe_checkout_session_id", sessionId)
        .maybeSingle();
      if (backErr) return json({ ok: false, error: `purchase: ${backErr.message}` }, 500);
      const p = back as RefillPurchase | null;
      purchase = p ? { status: p.status, line: purchaseLine(p), tier: p.tier, ends_at: p.ends_at } : null;
    }
  }

  // ── The place's Premier now ─────────────────────────────────────────────
  const nowIso = new Date().toISOString();
  const [checks, rowsRes, managers, noRefund] = await Promise.all([
    Promise.all(([1, 2] as RefillTier[]).map((t) => checkRefill(admin, placeId, t, plans ? { upgradeOk: true } : {}))),
    admin
      .from("place_manual_premier")
      .select("tier, starts_at, ends_at, source")
      .eq("place_id", placeId)
      .gt("ends_at", nowIso)
      .order("starts_at", { ascending: true })
      .limit(50),
    refillSeats(admin, placeId).then(
      (rows) => ({ rows, error: null }),
      (err: unknown) => ({ rows: [] as ManagerRow[], error: err instanceof Error ? err.message : String(err) }),
    ),
    // MESITA-5670: the no-refunds line the Upgrade page prints; never fails.
    readPlaceNoRefund(admin),
  ]);
  if (rowsRes.error) return json({ ok: false, error: `refill: ${rowsRes.error.message}` }, 500);
  if (managers.error) return json({ ok: false, error: `managers: ${managers.error}` }, 500);
  if (checks[0].result !== "ok" && checks[0].code === "not_found") {
    return json({ ok: false, code: "not_found", error: "This place isn't on Mesita yet." }, 404);
  }

  // A zero-length row is an ended grant kept for replay: never shown.
  const refill = ((rowsRes.data ?? []) as Array<{ tier: number; starts_at: string; ends_at: string; source: string }>)
    .filter((r) => r.ends_at > r.starts_at);
  const seats = managers.rows.filter((r) => isLiveManager(r));
  const owner = user && seats.some((r) => r.consumer_id === user.id)
    ? "you"
    : seats.some((r) => r.role === "owner")
    ? "other"
    : "none";
  // The same rule consumer-premier-refill-start enforces (MESITA-5668): a
  // claimed place sells only to its owner, so nobody else is shown a pack to
  // press. An editor reads owner "you" (the ownership box) and is refused too.
  const mayBuy = mayBuyRefill(managers.rows, user?.id ?? null);

  // What each pack would charge now (MESITA-5703): only with the flag on and
  // a check that passed; an upgrade reads its quote.
  const offers: Array<{ offer?: RefillOffer; code?: string }> = plans
    ? await Promise.all(([1, 2] as RefillTier[]).map((tier, i) => offerFor(admin, placeId, tier, checks[i])))
    : [{}, {}];

  return json({
    ok: true,
    level: checks[0].level,
    // The Upgrade page lays out the plan rows (MESITA-5747) only on this
    // word: a read whose packs are all refused carries no `kind`, so the
    // flag itself is said.
    plans,
    signed_in: user != null,
    owner,
    refill,
    subscription: null,
    packs: ([1, 2] as RefillTier[]).map((tier, i) => {
      const c = checks[i];
      const { offer, code: offerCode } = offers[i];
      const notice = (offer && upgradeNotice(offer)) ?? refillNotice(c, tier);
      const ok = c.result === "ok" && !offerCode;
      return {
        tier,
        days: offer ? offer.days : REFILL_PACK_DAYS,
        price_cents: offer ? offer.amount_cents : REFILL_PACK_CENTS[tier],
        currency: PREMIER_CURRENCY,
        ...(offer ? { kind: offer.kind, ends_at: offer.ends_at } : {}),
        available: ok && mayBuy,
        ...(c.result !== "ok" ? { code: c.code } : offerCode ? { code: offerCode } : mayBuy ? {} : { code: "owner_only" }),
        ...(notice ? { notice } : {}),
      };
    }),
    no_refund: noRefund,
    ...(purchase === undefined ? {} : { purchase }),
  });
}

/** One pack's offer for the read; a refused check offers nothing. */
async function offerFor(
  admin: SupabaseClient,
  placeId: string,
  tier: RefillTier,
  check: RefillCheck,
): Promise<{ offer?: RefillOffer; code?: string }> {
  if (check.result !== "ok") return {};
  const priced = await refillOffer(admin, placeId, tier, check);
  return priced.ok ? { offer: priced.offer } : { code: priced.code };
}
