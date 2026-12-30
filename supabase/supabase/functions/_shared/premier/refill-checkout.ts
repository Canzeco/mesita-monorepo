// consumer-premier-refill-start's work past the door and the body parse
// (MESITA-5448): the checks, the purchase row and the Upgrade's Stripe Checkout.
//
// Who may buy (MESITA-6931, Pato 2026-12-14: "anyone can upgrade a place,
// even if they don't own the place"): anyone, for any place, claimed or not.
// Owning a place never gates the sale. The Business Console's door
// (startOwnerRefill) stays the owner's own.
//
// With genesis_premier_plans on (MESITA-5703) the server names the purchase
// (new, upgrade for the difference, renew) and its amount, and a place holds
// one open purchase at a time, whatever its tier (MESITA-5893: a Pro renewal
// and a Pro to Max upgrade never wait for payment side by side): a second
// start resumes the same guest's open Checkout for the same plan, closes the
// same guest's Checkout for another plan, or is refused in_progress while
// someone else's is open. A resumed start answers the very fields a new one
// does (url, notice) plus `resumed: true`. The settle is the backstop:
// premier_add_days refuses a paid Pro year while Max days are left, so a
// renewal paid around an upgrade is refunded, never queued behind Max.
//
// Two doors share startRefill (MESITA-5733): consumer-premier-refill-start
// (any signed-in guest, the place page in the app) and business-premier-start
// (startOwnerRefill: the owner, the Business Console's Premier page). Kind,
// amount, refusals, the purchase row (consumer_id is the buyer) and settling
// are the same for both.
//
// A third door, with no sign-in (MESITA-6904): consumer-premier-anonymous-start
// (startAnonymousRefill), mesita.ai's Upgrade page for a place. `user` is null:
// the purchase row has consumer_id null, Checkout names no Customer, and only
// any place is sold, claimed or not (MESITA-6931). One open purchase per place holds for this door whatever
// genesis_premier_plans says: a second press gets the open anonymous
// Checkout back, and a signed-in guest's open Checkout answers 409 in_progress. The address's
// start slot is spent before anything is read.
//
// Mesita Go (go.mesita.ai/premier, MESITA-8186) is the same third door with
// its own return address: only Go's server, proven by its secret, may use it,
// and only while `go_premier` is on. It also sends the price it showed
// (`shown_cents`), so nobody pays an amount the button did not say.

import { errorMessage } from "../core/errors.ts";
import { placeCheckoutPhoto } from "../places/place-checkout-photo.ts";
import { premierPackForCharge, PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import { loadEnrichmentConfigStrict } from "../enrich/enrichment-config.ts";
import { clientIp, ipKeyOf } from "../places/place-create-start.ts";
import { supabasePlaceCreateDb } from "../places/place-create-store.ts";
import type { OpenRequest } from "../core/request.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { canManage, MANAGER_COLUMNS, type ManagerRow, ownerOnly, placeAccess } from "../business/place-access.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import {
  checkRefill,
  parseRefillStart,
  REFILL_PACK_DAYS,
  REFILL_REFUSED,
  refillCheckoutParams,
  refillNotice,
  type RefillOffer,
  refillOffer,
  type RefillStart,
  type RefillTier,
  upgradeNotice,
} from "./premier-purchase.ts";
import {
  expireOpenRefill,
  insertRefillPurchase,
  PURCHASE_COLUMNS,
  type RefillPurchase,
  setRefillSession,
  settleRefillPurchase,
} from "./refill-purchase-rows.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "../consumers/stripe-customer.ts";
import { flagOn } from "../core/flags.ts";
import { goCall } from "../core/go-server.ts";

/** The place's unrevoked seats. Throws on a failed read. */
export async function refillSeats(admin: SupabaseClient, placeId: string): Promise<ManagerRow[]> {
  const { data, error } = await admin
    .from("place_members")
    .select(MANAGER_COLUMNS)
    .eq("place_id", placeId)
    .is("revoked_at", null);
  if (error) throw new Error(`place_members: ${error.message}`);
  return (data ?? []) as unknown as ManagerRow[];
}

/** Stripe for the sale; a test passes its own. `stripe: null` is no key. */
export type RefillStripe = { stripe: StripeCall | null; livemode: boolean };

export function envStripe(): RefillStripe {
  const key = boostStripeKey();
  return { stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
}

const refused = (code: string, status = 200) =>
  json({ ok: false, code, error: REFILL_REFUSED[code] ?? "This place can't take an Upgrade right now." }, status);

/** A purchase row still open with no Checkout this long is a start that died
 *  before its url left: nobody can pay it, so it no longer blocks a new one. */
export const SESSIONLESS_DEAD_MS = 2 * 60 * 1000;

type OpenRow = RefillPurchase & { consumer_id: string | null };

/** The open purchases of a place in this mode, every tier, oldest first
 *  (MESITA-5893: one open purchase per place, so an upgrade and a renewal
 *  are never paid side by side). */
export async function openPurchases(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<OpenRow[]> {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .select(`${PURCHASE_COLUMNS}, consumer_id`)
    .eq("place_id", placeId)
    .eq("livemode", livemode)
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(10);
  if (error) throw new Error(`open_purchases: ${error.message}`);
  return (data ?? []) as unknown as OpenRow[];
}

type StartOptions = {
  /** The place's owner may close an unpaid Checkout nobody signed in for
   *  (MESITA-8186): a stranger's open tab never keeps the owner waiting. */
  overUnnamed?: boolean;
  /** The amount the buyer was shown, when the page sends it: any other is
   *  refused `price_changed`, and an open Checkout at another is closed. */
  shownCents?: number;
};

/** What an open purchase of the same place means for a new start: `clear`
 *  (it ended: closed or settled here) or a Response (resume the same guest's
 *  live Checkout, or in_progress). `mayClear` false (the check after our own
 *  insert) never settles or expires the other row: it only answers. */
async function twinAnswer(
  admin: SupabaseClient,
  stripe: StripeCall,
  twin: OpenRow,
  /** null: the buyer with no sign-in, whose own rows are the anonymous ones. */
  userId: string | null,
  nowMs: number,
  mayClear: boolean,
  /** The plan this start pays for; the same guest's open Checkout for
   *  another plan (MESITA-5893) is closed, not resumed. */
  tier: RefillTier,
  /** The fields a resumed start answers besides url (the new start's). */
  resumedFields: Record<string, unknown>,
  opts: StartOptions,
): Promise<"clear" | Response> {
  const sessionId = twin.stripe_checkout_session_id;
  if (!sessionId) {
    if (mayClear && nowMs - Date.parse(twin.created_at) > SESSIONLESS_DEAD_MS) {
      await expireOpenRefill(admin, twin.id);
      return "clear";
    }
    return refused("in_progress", 409);
  }
  const session = await stripe("GET", `checkout/sessions/${encodeURIComponent(sessionId)}`);
  if (session.status === "open" && session.payment_status !== "paid") {
    const mine = twin.consumer_id === userId;
    const otherPlan = twin.tier !== tier || (opts.shownCents !== undefined && twin.amount_cents !== opts.shownCents);
    const unnamed = opts.overUnnamed === true && twin.consumer_id === null;
    if (mayClear && ((mine && otherPlan) || unnamed)) {
      try {
        await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
      } catch {
        // Paid or closed meanwhile: Stripe's word stands, this start waits.
        return refused("in_progress", 409);
      }
      await expireOpenRefill(admin, twin.id);
      return "clear";
    }
    if (mine && !otherPlan && typeof session.url === "string") {
      return json({ ok: true, url: session.url, resumed: true, ...sessionField(userId, sessionId), ...resumedFields });
    }
    return refused("in_progress", 409);
  }
  if (!mayClear) return refused("in_progress", 409);
  // Paid or expired: settle it now, through the one settle every runner uses.
  // Expired clears the way; paid changed the place, so this start is refused
  // and the guest reads the plan again.
  const after = await settleRefillPurchase(admin, stripe, twin, nowMs);
  return after === "expired" ? "clear" : refused("in_progress", 409);
}

/** A buyer with no sign-in has only the Checkout's id to ask by later: Mesita
 *  Go keeps it in its cookie. It is in the url already. */
const sessionField = (userId: string | null, sessionId: string) => (userId === null ? { session_id: sessionId } : {});

/** The Checkout url (and notice), a refusal, or the 502 after cleanup. */
export async function startRefill(
  /** `user` null: the guest web's buyer with no sign-in (MESITA-6904). */
  ctx: { admin: SupabaseClient; user: AuthedUser | null },
  start: RefillStart,
  money: RefillStripe = envStripe(),
  door: string = "consumer-premier-refill-start",
  opts: StartOptions = {},
): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user?.id ?? null;

  // MESITA-5703: on, the server sells upgrades for the difference and renewals.
  const plans = await flagOn(admin, "genesis_premier_plans");

  const check = await checkRefill(admin, start.placeId, start.tier, plans ? { upgradeOk: true } : {});
  if (check.result !== "ok") return refused(check.code ?? "not_found");

  const { stripe, livemode } = money;
  if (!stripe) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);

  // MESITA-6354/6375/6388: Admin › Pricing's prices, one in every country,
  // read strictly, once: a failed read opens nothing (never the seed's).
  let pack: Record<1 | 2, number>;
  try {
    pack = await premierPackForCharge(admin);
  } catch (err) {
    console.error(`[${door}] prices_unavailable`, JSON.stringify({ place_id: start.placeId, error: errorMessage(err) }));
    return json(PRICES_UNREADABLE, 503);
  }

  let offer: RefillOffer | undefined;
  let resumedFields: Record<string, unknown> = {};
  // MESITA-6904: with no sign-in, one open purchase per place always holds.
  const single = plans || userId === null;
  if (single) {
    // One open purchase per place, any tier (MESITA-5893): an earlier one is
    // resumed, waited for, or cleared when it ended. A resumed start answers
    // what a new one would: the notice of this plan.
    const priced = plans ? await refillOffer(admin, start.placeId, start.tier, check, pack) : null;
    const notice = priced?.ok ? (upgradeNotice(priced.offer) ?? refillNotice(check, start.tier)) : refillNotice(check, start.tier);
    resumedFields = notice ? { notice } : {};
    const nowCents = priced?.ok ? priced.offer.amount_cents : pack[start.tier];
    if (opts.shownCents !== undefined && opts.shownCents !== nowCents && priced?.ok !== false) return refused("price_changed", 409);
    const nowMs = Date.now();
    for (const twin of await openPurchases(admin, start.placeId, livemode)) {
      const answer = await twinAnswer(admin, stripe, twin, userId, nowMs, true, start.tier, resumedFields, opts);
      if (answer !== "clear") return answer;
    }
    if (priced && !priced.ok) return refused(priced.code);
    if (priced) offer = priced.offer;
  }

  const amountCents = offer ? offer.amount_cents : pack[start.tier];
  // MESITA-6375: what the purchase charges.
  console.log(`[${door}] priced`, JSON.stringify({
    place_id: start.placeId,
    tier: start.tier,
    kind: offer?.kind ?? "pack",
    charge_cents: amountCents,
  }));

  const { data: row, error: insertErr } = await insertRefillPurchase(admin, {
    consumer_id: userId,
    place_id: start.placeId,
    tier: start.tier,
    days: offer ? offer.days : REFILL_PACK_DAYS,
    amount_cents: amountCents,
    currency: PREMIER_CURRENCY,
    livemode,
    ...(offer ? { kind: offer.kind } : {}),
  });
  if (insertErr || !row) {
    return failWithRequestId("refill-checkout", "Couldn't start the payment. Try again.", insertErr?.message ?? "no row", { step: "purchase_insert", place_id: start.placeId });
  }
  const purchaseId = row.id as string;

  if (single) {
    // Two starts at once both passed the read above. Each looks again after
    // its own insert: whoever sees another open row of the tier steps back
    // (closes its own row before any Stripe call) and answers that one. Of
    // two inserts, the later one always sees the earlier; at worst both step
    // back and the guest presses again. Never two Checkouts.
    const others = (await openPurchases(admin, start.placeId, livemode)).filter((p) => p.id !== purchaseId);
    if (others.length > 0) {
      await expireOpenRefill(admin, purchaseId);
      const answer = await twinAnswer(admin, stripe, others[0], userId, Date.now(), false, start.tier, resumedFields, opts);
      return answer === "clear" ? refused("in_progress", 409) : answer;
    }
  }

  try {
    const [customer, photo] = await Promise.all([
      user ? ensureCustomer(admin, stripe, user.id, user.email ?? null, livemode) : Promise.resolve(null),
      placeCheckoutPhoto(admin, start.placeId),
    ]);
    const session = await stripe(
      "POST",
      "checkout/sessions",
      refillCheckoutParams({
        customer,
        purchaseId,
        placeId: start.placeId,
        consumerId: userId,
        tier: start.tier,
        placeName: check.name ?? "Mesita place",
        photo,
        returnUrl: start.returnUrl,
        nowSec: Math.floor(Date.now() / 1000),
        packCents: pack,
        ...(offer ? { offer } : {}),
      }),
      { idempotencyKey: `refill-checkout:${purchaseId}` },
    );
    const sessionId = String(session.id ?? "");

    // Settling finds the Checkout through this id, so a purchase without it
    // is a payment nobody can grant: retried once, then the session is
    // expired and no url is sent.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error, written } = await setRefillSession(admin, purchaseId, sessionId);
      if (!error && written) {
        const notice = (offer && upgradeNotice(offer)) ?? refillNotice(check, start.tier);
        return json({ ok: true, url: session.url, ...sessionField(userId, sessionId), ...(notice ? { notice } : {}) });
      }
      if (!error) {
        // Another start expired this purchase while Stripe was slow: a payment
        // here would never be granted, so the session is closed instead.
        console.error(`[${door}] purchase_no_longer_open`, JSON.stringify({ purchase_id: purchaseId }));
        break;
      }
      console.error(`[${door}] session_write attempt ${attempt + 1}:`, error.message);
    }
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      console.error(`[${door}] expire_failed`, JSON.stringify({ purchase_id: purchaseId, session_id: sessionId, error: String(err) }));
    }
  } catch (err) {
    console.error(`[${door}]`, err);
  }
  await expireOpenRefill(admin, purchaseId);
  const requestId = crypto.randomUUID();
  console.error(`[${door}] checkout_failed`, JSON.stringify({ request_id: requestId, purchase_id: purchaseId }));
  return json({ ok: false, error: "Couldn't open checkout. Try again.", request_id: requestId }, 502);
}

// ── The owner's door: business-premier-start (MESITA-5733) ─────────────────

/** Is this the place's Premier page in the Business Console, where Checkout
 *  sends the owner back? A Mesita address (isAllowedReturnUrl) whose path is
 *  /places/<place_id>/premier. Pure. */
export function isPremierPageUrl(raw: string, placeId: string): boolean {
  if (!isAllowedReturnUrl(raw)) return false;
  const path = new URL(raw).pathname.replace(/\/+$/, "");
  return path === `/places/${placeId}/premier`;
}

/** The answer while genesis_premier_plans is off: the door does not exist yet. */
function premierNotAvailable(): Response {
  return json({ ok: false, code: "not_available", error: "Buying Premier here isn't available yet" }, 404);
}

/** business-premier-start past the Google door: the flag, the body, the
 *  caller's seat at the place, owner only, then the very start the guest's
 *  door runs (startRefill). Body { place_id, tier, return_url }; return_url
 *  must be the place's Premier page. A caller with no seat at the place, or
 *  an editor, gets 403 owner_only before any purchase row or Stripe call. */
export async function startOwnerRefill(
  ctx: { admin: SupabaseClient; user: AuthedUser },
  body: Record<string, unknown>,
  money?: RefillStripe,
): Promise<Response> {
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "genesis_premier_plans"))) return premierNotAvailable();

  const parsed = parseRefillStart(body);
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  const { start } = parsed;
  if (!isPremierPageUrl(start.returnUrl, start.placeId)) {
    return json({ ok: false, code: "return_url_invalid", error: "return_url is not this place's Premier page" }, 400);
  }

  let access;
  try {
    access = await placeAccess(admin, user, start.placeId);
  } catch (err) {
    return failWithRequestId("business-premier-start", "Couldn't check your access. Try again.", err);
  }
  // No seat here, or an editor's: the plan is the owner's alone.
  if (!access || !canManage(access.role)) return ownerOnly();

  return await startRefill(ctx, start, money ?? envStripe(), "business-premier-start", { overUnnamed: true });
}

// ── The door with no sign-in: consumer-premier-anonymous-start (MESITA-6904) ─

/** Is this the place's Upgrade page on mesita.ai, where Checkout sends the
 *  buyer back? A Mesita address (isAllowedReturnUrl) whose path is
 *  /place/<slug or id>/upgrade. Pure. */
export function isWebUpgradePageUrl(raw: string): boolean {
  if (!isAllowedReturnUrl(raw)) return false;
  return /^\/place\/[^/]+\/upgrade\/?$/.test(new URL(raw).pathname);
}

/** Is this the place's Premier page on Mesita Go? The whole address, to the
 *  letter: `*.mesita.ai` says nothing here. Pure. */
export function isGoPremierUrl(raw: string, placeId: string): boolean {
  return raw === `https://go.mesita.ai/premier?place=${placeId}`;
}

/** The address's start slot: Creation's starts per address per hour, the
 *  same count the anonymous Add a place spends (one address opens that many
 *  Checkouts an hour on the web, whatever they sell). False past it. */
async function takeAddressSlot(admin: SupabaseClient, serviceKey: string, address: string): Promise<boolean> {
  const config = await loadEnrichmentConfigStrict(admin);
  return await supabasePlaceCreateDb(admin).ipTake(await ipKeyOf(serviceKey, address), config.enrichConsumerCreateStartsPerIpHour);
}

/** consumer-premier-anonymous-start past the door: a year of Premier for a
 *  place nobody owns, with no sign-in. Body { place_id, return_url }:
 *  never a tier, a price or a kind (the tier is Premier).
 *  return_url must be the place's Upgrade page on mesita.ai, or its Premier
 *  page on Mesita Go when Go's server asks and its door is open (then with
 *  `shown_cents`, the price on its button). The caller's
 *  address must be known and takes one start slot before any read. Then the
 *  very start the guest's door runs, with no payer. */
export async function startAnonymousRefill(
  ctx: OpenRequest & { req: Request },
  body: Record<string, unknown>,
  money?: RefillStripe,
  takeSlot: (admin: SupabaseClient, serviceKey: string, address: string) => Promise<boolean> = takeAddressSlot,
): Promise<Response> {
  const { admin, env, req } = ctx;
  const parsed = parseRefillStart({ place_id: body.place_id, tier: 1, return_url: body.return_url });
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  const fromGo = isGoPremierUrl(parsed.start.returnUrl, parsed.start.placeId);
  const shown = body.shown_cents;
  if (fromGo) {
    if (goCall(req.headers) !== "proven") return json({ ok: false, code: "go_refused", error: "This page can't start a payment" }, 403);
    if (!(await flagOn(admin, "go_premier"))) return json({ ok: false, code: "closed", error: "Premier isn't sold here right now" }, 409);
    if (typeof shown !== "number" || !Number.isInteger(shown)) return json({ ok: false, code: "shown_cents_invalid", error: "shown_cents must be the price shown" }, 400);
  } else if (!isWebUpgradePageUrl(parsed.start.returnUrl)) {
    return json({ ok: false, code: "return_url_invalid", error: "return_url is not a place's Upgrade page" }, 400);
  }
  const address = clientIp(req.headers);
  if (address === "unknown") {
    return json({ ok: false, code: "address_unknown", error: "Couldn't start this payment. Try again." }, 400);
  }
  let allowed: boolean;
  try {
    allowed = await takeSlot(admin, env.serviceKey, address);
  } catch (err) {
    return failWithRequestId(ANONYMOUS_DOOR, "Couldn't start the payment. Try again.", err, { step: "address_slot" });
  }
  if (!allowed) return json({ ok: false, code: "slow_down", error: "Too many tries. Try again in an hour." }, 429);
  return await startRefill({ admin, user: null }, parsed.start, money ?? envStripe(), ANONYMOUS_DOOR, fromGo ? { shownCents: shown as number } : {});
}

const ANONYMOUS_DOOR = "consumer-premier-anonymous-start";
