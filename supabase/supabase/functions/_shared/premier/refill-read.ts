// consumer-premier-refill-get's work past the door and the body read
// (MESITA-5448): a place's Premier for the Premier tab, after settling the
// signed-in guest's own open purchases on it.
//
// With genesis_premier_plans on (MESITA-5703) each pack also says what the
// server would sell: its kind (new, upgrade, renew), the amount it would
// charge (an upgrade's quote for the difference) and the end date after it.
// While someone else's Checkout for the place is open (MESITA-5893: one open
// purchase per place, any tier) every pack reads available: false with code
// in_progress, the word the start would answer.
//
// MESITA-6554: for the place's live owner, with genesis_partners on, the read
// adds `saved_code` (the place's saved partner code and its check now, or
// null); the Upgrade page starts its code field with it.
//
// MESITA-6904: consumer-premier-anonymous-get (mesita.ai's Upgrade page, no
// sign-in) reads through here with `anonymousBuyer`: no session exists, so
// with `session_id` (Checkout's return) it settles that purchase if it was
// bought with no sign-in (consumer_id null) and says what became of it. The
// Checkout's id, known only from the return address, is the capability. An
// open Checkout nobody signed in for never reads as someone else's: the start
// resumes or replaces it, so the pack stays available.

import { placeRenews } from "./premier-subscription-read.ts";
import { premierPackCents } from "../pricing/platform-prices.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";

const READ_FAILED = "Couldn't read this place's plan. Try again.";
import type { AuthedUser } from "../core/auth.ts";
import { CHECKOUT_TTL_SEC, PREMIER_CURRENCY } from "./boost.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { isPlaceOwner, openPurchases, refillSeats, SESSIONLESS_DEAD_MS } from "./refill-checkout.ts";
import { readSavedCodeView } from "../partners/saved-code.ts";
import {
  checkRefill,
  isSoldTier,
  PURCHASE_COLUMNS,
  purchaseLine,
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
import { boostLivemode, boostStripeKey, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaceNoRefund } from "../wallet/checkout-copy-read.ts";

/** The Premier tab's answer; `user` is null for a signed-out read. */
export async function readRefill(
  ctx: { admin: SupabaseClient; user: AuthedUser | null },
  input: { placeId: string; sessionId: string | null; anonymousBuyer?: boolean },
): Promise<Response> {
  const { admin, user } = ctx;
  const { placeId, sessionId } = input;

  const livemode = boostLivemode();
  const plans = await flagOn(admin, "genesis_premier_plans");

  // ── The guest's own purchases here, settled first ───────────────────────
  let purchase: PurchaseState | undefined;
  if (user) {
    const key = boostStripeKey();
    const mine = await settleOwnPurchases(admin, key ? stripeClient(key) : null, user.id, placeId, livemode, sessionId);
    if (!mine.ok) return json({ ok: false, error: mine.error }, 500);
    purchase = mine.purchase;
  } else if (input.anonymousBuyer && sessionId) {
    const key = boostStripeKey();
    const back = await settleAnonymousPurchase(admin, key ? stripeClient(key) : null, placeId, sessionId);
    if (!back.ok) return json({ ok: false, error: back.error }, 500);
    purchase = back.purchase;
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
  if (rowsRes.error) return failWithRequestId("refill-read", READ_FAILED, rowsRes.error.message, { step: "refill" });
  if (managers.error) return failWithRequestId("refill-read", READ_FAILED, managers.error, { step: "managers" });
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
  // Anyone may buy for any place (MESITA-6931): `owner` only feeds the
  // ownership box, never whether a pack can be pressed.
  const mayBuy = true;

  const busy = (plans || input.anonymousBuyer === true) &&
    (await othersCheckoutOpen(admin, placeId, livemode, user?.id ?? null, Date.now(), input.anonymousBuyer === true));
  const quoted = await quotePacks(admin, placeId, plans, checks, mayBuy, busy);
  // MESITA-7478: a place whose owner's subscription renews by itself is sold
  // no one-time year. A failed read leaves the packs: the start refuses.
  const subscribed = await placeRenews(admin, placeId, livemode).catch((err: unknown) => {
    console.error("[premier-refill-read] subscription", String(err));
    return false;
  });
  const packs = subscribed ? quoted.map((p) => ({ ...p, available: false, code: p.code ?? "subscribed" })) : quoted;
  // MESITA-6554: the place's saved partner code, for its live owner only
  // (the one a start applies it for), checked now; codes on only.
  const savedCode = user && plans && isPlaceOwner(managers.rows, user.id) && (await flagOn(admin, "genesis_partners").catch(() => false))
    ? await readSavedCodeView(admin, placeId, user.id)
    : null;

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
    packs,
    no_refund: noRefund,
    saved_code: savedCode,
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

/** The Premier tab's word on one purchase: its status and line. */
export type PurchaseState = { status: string; line: string; tier: number; ends_at: string | null } | null;

/** The most one Upgrade page read spends settling with Stripe. */
export const SETTLE_BUDGET_MS = 3000;

/** Settles this buyer's own open and paid purchases at the place through
 *  settleRefillPurchase (the one settle every runner uses; `stripe` null is
 *  no key, nothing settled), then, with `sessionId` (Checkout's return), what
 *  became of that purchase: `purchase` absent without one, null when it is
 *  not this buyer's. Shared by consumer-premier-refill-get and
 *  business-premier-get (MESITA-5733). */
export async function settleOwnPurchases(
  admin: SupabaseClient,
  stripe: StripeCall | null,
  userId: string,
  placeId: string,
  livemode: boolean,
  sessionId: string | null,
): Promise<{ ok: true; purchase?: PurchaseState } | { ok: false; error: string }> {
  const { data: mine, error: mineErr } = await admin
    .from("premier_refill_purchases")
    .select(PURCHASE_COLUMNS)
    .eq("consumer_id", userId)
    .eq("place_id", placeId)
    .eq("livemode", livemode)
    .in("status", ["open", "paid"])
    .order("created_at", { ascending: false })
    .limit(5);
  if (mineErr) return { ok: false, error: `purchases: ${mineErr.message}` };
  if (stripe && (mine ?? []).length > 0) {
    const now = Date.now();
    // Newest first, inside a total budget: what is left waits for the cron
    // sweep (MESITA-6187).
    for (const p of (mine ?? []) as RefillPurchase[]) {
      if (Date.now() - now >= SETTLE_BUDGET_MS) break;
      try {
        await settleRefillPurchase(admin, stripe, p, now);
      } catch (err) {
        // The buyer sees the purchase as it stands; the next read or the
        // cron sweep settles it.
        console.error("[premier-refill-read] settle", p.id, String(err));
      }
    }
  }
  if (!sessionId) return { ok: true };
  const { data: back, error: backErr } = await admin
    .from("premier_refill_purchases")
    .select(PURCHASE_COLUMNS)
    .eq("consumer_id", userId)
    .eq("place_id", placeId)
    .eq("stripe_checkout_session_id", sessionId)
    .maybeSingle();
  if (backErr) return { ok: false, error: `purchase: ${backErr.message}` };
  const p = back as RefillPurchase | null;
  return { ok: true, purchase: p ? { status: p.status, line: purchaseLine(p), tier: p.tier, ends_at: p.ends_at } : null };
}

/** The purchase a Checkout with no sign-in paid for (MESITA-6904), settled
 *  through the one settle, then its status and line. Only a row with no
 *  buyer (consumer_id null) at this place is read: a guest's own purchase
 *  answers null, like none. */
export async function settleAnonymousPurchase(
  admin: SupabaseClient,
  stripe: StripeCall | null,
  placeId: string,
  sessionId: string,
): Promise<{ ok: true; purchase: PurchaseState } | { ok: false; error: string }> {
  const read = () =>
    admin
      .from("premier_refill_purchases")
      .select(PURCHASE_COLUMNS)
      .is("consumer_id", null)
      .eq("place_id", placeId)
      .eq("stripe_checkout_session_id", sessionId)
      .maybeSingle();
  const first = await read();
  if (first.error) return { ok: false, error: `purchase: ${first.error.message}` };
  let p = first.data as RefillPurchase | null;
  if (!p) return { ok: true, purchase: null };
  if (stripe && (p.status === "open" || p.status === "paid")) {
    try {
      await settleRefillPurchase(admin, stripe, p, Date.now());
    } catch (err) {
      // The buyer sees the purchase as it stands; the next read or the cron settles it.
      console.error("[premier-refill-read] settle", p.id, String(err));
    }
    const again = await read();
    if (again.error) return { ok: false, error: `purchase: ${again.error.message}` };
    p = (again.data as RefillPurchase | null) ?? p;
  }
  return { ok: true, purchase: { status: p.status, line: purchaseLine(p), tier: p.tier, ends_at: p.ends_at } };
}

/** Is a Checkout for this place open for someone other than `userId`
 *  (MESITA-5893)? An open purchase counts while Stripe could still take its
 *  payment: with a session, for the Checkout's lifetime; without one, for
 *  the minute a start needs to attach it (SESSIONLESS_DEAD_MS). A failed read
 *  answers false: the start checks again and refuses in_progress itself.
 *  `anonymousBuyer` (MESITA-6904): the reader buys with no sign-in, so an
 *  open purchase with no buyer is theirs to resume, never someone else's. */
export async function othersCheckoutOpen(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  userId: string | null,
  nowMs: number = Date.now(),
  anonymousBuyer: boolean = false,
): Promise<boolean> {
  try {
    const open = await openPurchases(admin, placeId, livemode);
    return open.some((p) => {
      if (userId !== null && p.consumer_id === userId) return false;
      if (anonymousBuyer && p.consumer_id === null) return false;
      const age = nowMs - Date.parse(p.created_at);
      return p.stripe_checkout_session_id ? age < CHECKOUT_TTL_SEC * 1000 : age < SESSIONLESS_DEAD_MS;
    });
  } catch (err) {
    console.error("[premier-refill-read] open_purchases", String(err));
    return false;
  }
}

/** One plan as a page offers it now. */
type PackQuote = {
  tier: RefillTier;
  days: number;
  price_cents: number;
  currency: string;
  kind?: RefillOffer["kind"];
  ends_at?: string;
  available: boolean;
  code?: string;
  notice?: string;
};

/** Both plans with what the server would sell now: with genesis_premier_plans
 *  on (MESITA-5703) each says its kind, the amount it would charge (an
 *  upgrade's quote for the difference) and the end date after it. `checks`
 *  are premier_refill_check for tiers 1 and 2; `mayBuy` is whether this
 *  reader may press Buy at all (the code "owner_only" when not: only
 *  business-premier-get's editors, MESITA-6931); `busy`
 *  that another guest's Checkout is open (the code "in_progress"). The same
 *  quote consumer-premier-refill-get and business-premier-get answer. */
export async function quotePacks(
  admin: SupabaseClient,
  placeId: string,
  plans: boolean,
  checks: readonly RefillCheck[],
  mayBuy: boolean,
  /** Someone else's Checkout for the place is open (othersCheckoutOpen). */
  busy: boolean = false,
): Promise<PackQuote[]> {
  // MESITA-6354/6388: Admin › Pricing's prices, one in every country.
  const pack = await premierPackCents(admin);
  const offers: Array<{ offer?: RefillOffer; code?: string }> = plans
    ? await Promise.all(([1, 2] as RefillTier[]).map((tier, i) => offerFor(admin, placeId, tier, checks[i])))
    : [{}, {}];
  // MESITA-6696: only the sold tiers (Premier) are quoted; Max is retired.
  return ([1, 2] as RefillTier[]).flatMap((tier, i) => isSoldTier(tier) ? [i] : []).map((i) => {
    const tier = ([1, 2] as RefillTier[])[i];
    const c = checks[i];
    const { offer, code: offerCode } = offers[i];
    const notice = (offer && upgradeNotice(offer)) ?? refillNotice(c, tier);
    const ok = c.result === "ok" && !offerCode;
    return {
      tier,
      days: offer ? offer.days : REFILL_PACK_DAYS,
      price_cents: offer ? offer.amount_cents : pack[tier],
      currency: PREMIER_CURRENCY,
      ...(offer ? { kind: offer.kind, ends_at: offer.ends_at } : {}),
      available: ok && mayBuy && !busy,
      ...(c.result !== "ok"
        ? { code: c.code }
        : offerCode
        ? { code: offerCode }
        : !mayBuy
        ? { code: "owner_only" }
        : busy
        ? { code: "in_progress" }
        : {}),
      ...(notice ? { notice } : {}),
    };
  });
}
