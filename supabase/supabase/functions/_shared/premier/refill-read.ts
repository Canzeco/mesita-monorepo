// consumer-premier-refill-get's work past the door and the body read
// (MESITA-5448): a place's Premier for the Premier tab, after settling the
// signed-in guest's own open purchases on it.
//
// With genesis_premier_plans on (MESITA-5703) each pack also says what the
// server would sell: its kind (new, renew), the amount it would charge and
// the end date after it.
// While someone else's Checkout for the place is open (MESITA-5893: one open
// purchase per place) every pack reads available: false with code
// in_progress, the word the start would answer.
//
// MESITA-6904: consumer-premier-anonymous-get (mesita.ai's Upgrade page, no
// sign-in) reads through here with `anonymousBuyer`: no session exists, so
// with `session_id` (Checkout's return) it settles that purchase if it was
// bought with no sign-in (consumer_id null) and says what became of it. The
// Checkout's id, known only from the return address, is the capability. An
// open Checkout nobody signed in for never reads as someone else's: the start
// resumes or replaces it, so the pack stays available.

import { errorMessage } from "../core/errors.ts";
import { premierYearCents } from "../pricing/platform-prices.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";

const READ_FAILED = "Couldn't read this place's plan. Try again.";
import type { AuthedUser } from "../core/auth.ts";
import { CHECKOUT_TTL_SEC, PREMIER_CURRENCY } from "./boost.ts";
import { isLiveManager, type ManagerRow } from "../business/place-access.ts";
import { openPurchases, refillSeats, SESSIONLESS_DEAD_MS } from "./refill-checkout.ts";
import {
  checkRefill,
  PREMIER_TIER,
  REFILL_PACK_DAYS,
  type RefillCheck,
  type RefillOffer,
  refillOffer,
  refillNotice,
} from "./premier-purchase.ts";
import {
  PURCHASE_COLUMNS,
  purchaseLine,
  type RefillPurchase,
  settleRefillPurchase,
} from "./refill-purchase-rows.ts";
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
  const [check, rowsRes, managers, noRefund] = await Promise.all([
    checkRefill(admin, placeId),
    admin
      .from("place_manual_premier")
      .select("tier, starts_at, ends_at, source")
      .eq("place_id", placeId)
      .gt("ends_at", nowIso)
      .order("starts_at", { ascending: true })
      .limit(50),
    refillSeats(admin, placeId).then(
      (rows) => ({ rows, error: null }),
      (err: unknown) => ({ rows: [] as ManagerRow[], error: errorMessage(err) }),
    ),
    // MESITA-5670: the no-refunds line the Upgrade page prints; never fails.
    readPlaceNoRefund(admin),
  ]);
  if (rowsRes.error) return failWithRequestId("refill-read", READ_FAILED, rowsRes.error.message, { step: "refill" });
  if (managers.error) return failWithRequestId("refill-read", READ_FAILED, managers.error, { step: "managers" });
  if (check.result !== "ok" && check.code === "not_found") {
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

  const busyUntil = plans || input.anonymousBuyer === true
    ? await othersCheckoutUntil(admin, placeId, livemode, user?.id ?? null, Date.now(), input.anonymousBuyer === true)
    : null;
  const busy = busyUntil !== null;
  const packs = await quotePacks(admin, plans, check, mayBuy, busy);

  return json({
    ok: true,
    level: check.level,
    // The Upgrade page lays out the plan rows (MESITA-5747) only on this
    // word: a read whose packs are all refused carries no `kind`, so the
    // flag itself is said.
    plans,
    signed_in: user != null,
    owner,
    refill,
    subscription: null,
    packs,
    // When someone else's open payment ends, at the latest.
    ...(busyUntil === null ? {} : { busy_until: new Date(busyUntil).toISOString() }),
    no_refund: noRefund,
    ...(purchase === undefined ? {} : { purchase }),
  });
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
 *  open purchase with no buyer is theirs to resume, never someone else's.
 *  The place's owner reads the same way: their start closes it (MESITA-8186). */
export async function othersCheckoutOpen(...args: Parameters<typeof othersCheckoutUntil>): Promise<boolean> {
  return (await othersCheckoutUntil(...args)) !== null;
}

/** othersCheckoutOpen, answering when the last of them ends (ms), or null. */
async function othersCheckoutUntil(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  userId: string | null,
  nowMs: number = Date.now(),
  anonymousBuyer: boolean = false,
): Promise<number | null> {
  try {
    const open = await openPurchases(admin, placeId, livemode);
    const ends = open
      .filter((p) => !(userId !== null && p.consumer_id === userId) && !(anonymousBuyer && p.consumer_id === null))
      .map((p) => Date.parse(p.created_at) + (p.stripe_checkout_session_id ? CHECKOUT_TTL_SEC * 1000 : SESSIONLESS_DEAD_MS))
      .filter((end) => end > nowMs);
    return ends.length > 0 ? Math.max(...ends) : null;
  } catch (err) {
    console.error("[premier-refill-read] open_purchases", String(err));
    return null;
  }
}

/** The plan as a page offers it now. */
type PackQuote = {
  tier: typeof PREMIER_TIER;
  days: number;
  price_cents: number;
  currency: string;
  kind?: RefillOffer["kind"];
  ends_at?: string;
  available: boolean;
  code?: string;
  notice?: string;
};

/** What the server would sell now, a list of one (the shape installed apps
 *  read): a year of Premier. With genesis_premier_plans on (MESITA-5703) it
 *  says its kind and the end date after it. `mayBuy` is whether this
 *  reader may press Buy at all (the code "owner_only" when not: only
 *  business-premier-get's editors, MESITA-6931); `busy`
 *  that another guest's Checkout is open (the code "in_progress"). The same
 *  quote consumer-premier-refill-get and business-premier-get answer. */
export async function quotePacks(
  admin: SupabaseClient,
  plans: boolean,
  check: RefillCheck,
  mayBuy: boolean,
  /** Someone else's Checkout for the place is open (othersCheckoutOpen). */
  busy: boolean = false,
): Promise<PackQuote[]> {
  // MESITA-6354/6388: Admin › Pricing's price, one in every country.
  const yearCents = await premierYearCents(admin);
  const ok = check.result === "ok";
  const offer = plans && ok ? refillOffer(check, yearCents) : undefined;
  const notice = refillNotice(check);
  return [{
    tier: PREMIER_TIER,
    days: REFILL_PACK_DAYS,
    price_cents: yearCents,
    currency: PREMIER_CURRENCY,
    ...(offer ? { kind: offer.kind, ends_at: offer.ends_at } : {}),
    available: ok && mayBuy && !busy,
    ...(!ok
      ? { code: check.code }
      : !mayBuy
      ? { code: "owner_only" }
      : busy
      ? { code: "in_progress" }
      : {}),
    ...(notice ? { notice } : {}),
  }];
}
