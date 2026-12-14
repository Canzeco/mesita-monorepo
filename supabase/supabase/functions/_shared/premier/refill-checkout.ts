// consumer-premier-refill-start's work past the door and the body parse
// (MESITA-5448): the checks, the purchase row and the Upgrade's Stripe Checkout.
//
// Who may buy (MESITA-5668): anyone while the place has no live owner, as a
// sponsor; once it is claimed, only that owner. Everyone else is refused
// before a purchase row or a Stripe call exists.
//
// With genesis_premier_plans on (MESITA-5703) the server names the purchase
// (new, upgrade for the difference, renew) and its amount, and a place holds
// one open purchase at a time, whatever its tier (MESITA-5893: a Pro renewal
// and a Pro to Max upgrade never wait for payment side by side): a second
// start resumes the same guest's open Checkout for the same plan and price,
// closes the same guest's Checkout for another plan or price, or is refused
// in_progress while someone else's is open. A resumed start answers the very
// fields a new one does (url, notice, the partner code's list and discount)
// plus `resumed: true`. The settle is the backstop: premier_add_days refuses
// a paid Pro year while Max days are left, so a renewal paid around an
// upgrade is refunded, never queued behind Max.
//
// Two doors share startRefill (MESITA-5733): consumer-premier-refill-start
// (any signed-in guest, the place page in the app) and business-premier-start
// (startOwnerRefill: the owner, the Business Console's Premier page). Kind,
// amount, refusals, the purchase row (consumer_id is the buyer) and settling
// are the same for both.
//
// A partner code (MESITA-5752, behind genesis_partners): the body's optional
// `partner_code` is checked here again (code.ts partnerCodeForStart; since
// MESITA-6698 an owner may use their own code), and counts only on the
// place's first Premier purchase (first-purchase.ts; a later year answers
// `code_first_only`). A refused
// code answers its word and opens nothing; the code's "not found" is
// `code_not_found` here (MESITA-5893), so it never reads as the place's own
// not_found. A valid one takes 20% off the
// amount the server named (pack, upgrade difference or renewal), rounded
// half up; the row stores the code, the list amount and the discount, and
// Stripe charges the rest. Flag off: a sent code is refused with
// partner_codes_off and nothing opens (MESITA-5894), so the guest never pays
// the list price behind a discounted button.
//
// A saved code (MESITA-6554, partners/saved-code.ts): when the payer is the
// place's live owner and sends no code, the place's saved code is used, and
// checked again exactly like a typed one; a saved code that no longer checks
// ok is skipped (list price, as the screen that sent no code showed). A valid
// code the owner sends is saved for the place. A sponsor of an unowned place
// never gets the saved code.
//
// A third door, with no sign-in (MESITA-6904): consumer-premier-anonymous-start
// (startAnonymousRefill), mesita.ai's Upgrade page for a place. `user` is null:
// the purchase row has consumer_id null, Checkout names no Customer, and only
// a place nobody owns is sold (mayBuyRefill with no guest; a claimed place is
// 403 owner_only). One open purchase per place holds for this door whatever
// genesis_premier_plans says: a second press with the same code gets the open
// anonymous Checkout back, with another code it closes that one first, and a
// signed-in guest's open Checkout answers 409 in_progress. The address's
// start slot is spent before anything is read.

import { premierPackForCharge, PRICES_UNREADABLE } from "../pricing/platform-prices.ts";
import { loadEnrichmentConfigStrict } from "../enrich/enrichment-config.ts";
import { clientIp, ipKeyOf, supabasePlaceCreateDb } from "../places/place-create-payment.ts";
import type { OpenRequest } from "../core/request.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { failWithRequestId, json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { canManage, isLiveManager, MANAGER_COLUMNS, type ManagerRow, ownerOnly, placeAccess } from "../business/place-access.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import {
  checkRefill,
  expireOpenRefill,
  insertRefillPurchase,
  parseRefillStart,
  PURCHASE_COLUMNS,
  REFILL_PACK_DAYS,
  REFILL_REFUSED,
  refillCheckoutParams,
  refillNotice,
  type RefillOffer,
  refillOffer,
  type RefillPurchase,
  type RefillStart,
  type RefillTier,
  setRefillSession,
  settleRefillPurchase,
  upgradeNotice,
} from "./premier-purchase.ts";
import { boostLivemode, boostStripeKey, isAllowedReturnUrl, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { flagOn } from "../core/flags.ts";
import { MIN_CHARGE_CENTS } from "../wallet/money.ts";
import { partnerAnswerFields, partnerCodeForStart, partnerCodeSent, partnerPrice, type StartPartnerCode, startCodeRefusal } from "../partners/code.ts";
import { readSavedCode, saveCode } from "../partners/saved-code.ts";
import { placeHadPremierPurchase } from "./first-purchase.ts";
import { startPremierSubscription, subscriptionDoorDeps } from "./subscription-checkout.ts";

type Seat = Pick<ManagerRow, "consumer_id" | "role" | "revoked_at" | "expires_at">;

/** May this guest buy an Upgrade for a place with these seats? Yes while no
 *  live owner seat exists; then only the guest who holds it. A revoked or
 *  ended owner seat is no owner, an editor's seat never is, and a signed-out
 *  reader (null) may buy only where nobody owns. Pure. */
export function mayBuyRefill(seats: readonly Seat[], userId: string | null, now: number = Date.now()): boolean {
  const owners = seats.filter((r) => r.role === "owner" && isLiveManager(r, now));
  return owners.length === 0 || (userId !== null && owners.some((r) => r.consumer_id === userId));
}

/** Does this guest hold the place's live owner seat? Pure. */
export function isPlaceOwner(seats: readonly Seat[], userId: string | null, now: number = Date.now()): boolean {
  return userId !== null && seats.some((r) => r.role === "owner" && r.consumer_id === userId && isLiveManager(r, now));
}

/** The place's unrevoked seats, for mayBuyRefill. Throws on a failed read:
 *  a purchase is never opened on an owner nobody could read. */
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

function envStripe(): RefillStripe {
  const key = boostStripeKey();
  return { stripe: key ? stripeClient(key) : null, livemode: boostLivemode() };
}

/** MESITA-6698: a code on a place that already paid for Premier. */
export const CODE_FIRST_ONLY = {
  ok: false,
  code: "code_first_only",
  error: "A referral code works only on a place's first Premier purchase.",
  message: { en: "A referral code works only on a place's first Premier purchase", es: "El código de referido solo funciona en la primera compra de Premier del lugar" },
};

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

/** The partner fields a resumed start answers, from the open row itself: the
 *  same keys a new start sends (partnerAnswerFields). Pure. */
export function resumedPartnerFields(twin: Pick<RefillPurchase, "amount_cents" | "partner_code" | "list_amount_cents" | "discount_cents">, partner: StartPartnerCode): Record<string, unknown> {
  if (partner.status === "not_available") return { partner_code: "not_available" };
  if (partner.status !== "ok" || !twin.partner_code) return {};
  return {
    partner_code: twin.partner_code,
    list_cents: twin.list_amount_cents ?? twin.amount_cents + (twin.discount_cents ?? 0),
    discount_cents: twin.discount_cents ?? 0,
  };
}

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
  /** The plan and code this start pays for; the same guest's open Checkout
   *  for another plan (MESITA-5893) or at another price (another code, or
   *  none: MESITA-5752) is closed, not resumed. */
  want: { tier: RefillTier; code: string | null } | null = null,
  /** The fields a resumed start answers besides url (the new start's). */
  resumedFields: (twin: OpenRow) => Record<string, unknown> = () => ({}),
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
    const otherPlan = want !== null && (twin.tier !== want.tier || (twin.partner_code ?? null) !== want.code);
    if (twin.consumer_id === userId && mayClear && otherPlan) {
      try {
        await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
      } catch {
        // Paid or closed meanwhile: Stripe's word stands, this start waits.
        return refused("in_progress", 409);
      }
      await expireOpenRefill(admin, twin.id);
      return "clear";
    }
    if (twin.consumer_id === userId && !otherPlan && typeof session.url === "string") {
      return json({ ok: true, url: session.url, resumed: true, ...resumedFields(twin) });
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

/** The Checkout url (and notice), a refusal, or the 502 after cleanup. */
export async function startRefill(
  /** `user` null: the guest web's buyer with no sign-in (MESITA-6904). */
  ctx: { admin: SupabaseClient; user: AuthedUser | null },
  start: RefillStart,
  money: RefillStripe = envStripe(),
  door: string = "consumer-premier-refill-start",
): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user?.id ?? null;

  // MESITA-6462: on, Premier is a yearly Stripe subscription and the one-time
  // packs (new, renew, upgrade) are no longer sold here. Off until the
  // webhook handlers (MESITA-6463) land, so live sales do not change.
  if (await flagOn(admin, "premier_subscriptions")) {
    // A subscription needs a payer to renew and manage it: never sold with no sign-in.
    if (!user) return json({ ok: false, code: "sign_in_needed", error: "Buy this plan in the Mesita app." });
    return await startPremierSubscription(subscriptionDoorDeps(admin, money, (placeId) => refillSeats(admin, placeId)), user, start, door);
  }

  // MESITA-5703: on, the server sells upgrades for the difference and renewals.
  const plans = await flagOn(admin, "genesis_premier_plans");

  const check = await checkRefill(admin, start.placeId, start.tier, plans ? { upgradeOk: true } : {});
  if (check.result !== "ok") return refused(check.code ?? "not_found");

  // A claimed place's plan is its owner's alone (MESITA-5668). Read last,
  // right before the first write, so a claim that landed meanwhile counts.
  const seats = await refillSeats(admin, start.placeId);
  if (!mayBuyRefill(seats, userId)) return ownerOnly();
  // The place's live owner pays: the place's saved code applies (MESITA-6554).
  const payerOwns = isPlaceOwner(seats, userId);

  const { stripe, livemode } = money;
  if (!stripe) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);

  // The partner code, checked again here (MESITA-5752). A refused code opens
  // nothing; it never falls back to the full price.
  // MESITA-6554: an owner who sends no code gets the place's saved one,
  // checked again here like a typed code; a valid code the owner sends is
  // saved for the next checkout.
  let partner: StartPartnerCode;
  let fromSaved = false;
  try {
    let raw: unknown = start.partnerCode;
    if (payerOwns && !partnerCodeSent(raw) && (await flagOn(admin, "genesis_partners"))) {
      const saved = await readSavedCode(admin, start.placeId);
      if (saved) {
        raw = saved;
        fromSaved = true;
      }
    }
    partner = await partnerCodeForStart(admin, { raw, payerId: userId, placeId: start.placeId });
  } catch (err) {
    console.error(`[${door}] partner_code_failed`, err);
    return json({ ok: false, code: "partner_code_unavailable", error: "The code could not be checked. Try again." }, 503);
  }
  // A saved code the start applied by itself (the screen sent none, so it
  // showed the list price) that no longer checks ok is dropped: the start
  // charges the list price the screen showed. Refusing would leave the owner
  // no way to pay from a screen without Remove (the phone's Upgrade page).
  // A page that shows the saved code's discount sends the code itself, so its
  // refusal below still stops the start.
  if (fromSaved && partner.status !== "ok") {
    console.log(`[${door}] saved_code_skipped`, JSON.stringify({ place_id: start.placeId, status: partner.status }));
    partner = { status: "none" };
  }
  const codeRefused = startCodeRefusal(partner);
  // "not_found" is the place's word too: the code's is code_not_found.
  if (codeRefused) return json(codeRefused.code === "not_found" ? { ...codeRefused, code: "code_not_found" } : codeRefused);
  // MESITA-6698: a code counts only on the place's first Premier purchase. A
  // typed code on a later year is refused `code_first_only` and opens
  // nothing (the screen showed a discount); a saved code is skipped.
  if (partner.status === "ok") {
    let had: boolean;
    try {
      had = await placeHadPremierPurchase(admin, start.placeId, livemode);
    } catch (err) {
      console.error(`[${door}] first_purchase_read_failed`, err);
      return json({ ok: false, code: "partner_code_unavailable", error: "The code could not be checked. Try again." }, 503);
    }
    if (had && fromSaved) {
      console.log(`[${door}] saved_code_skipped`, JSON.stringify({ place_id: start.placeId, status: "not_first" }));
      partner = { status: "none" };
    } else if (had) {
      return json(CODE_FIRST_ONLY);
    }
  }
  const code = partner.status === "ok" ? partner.code : null;
  if (code && payerOwns && !fromSaved) {
    // Best effort: a failed save never stops the payment.
    await saveCode(admin, start.placeId, code).catch((err: unknown) => {
      console.error(`[${door}] saved_code_write_failed`, JSON.stringify({ place_id: start.placeId, error: err instanceof Error ? err.message : String(err) }));
    });
  }

  // MESITA-6354/6375/6388: Admin › Pricing's prices, one in every country,
  // read strictly, once: a failed read opens nothing (never the seed's).
  let pack: Record<1 | 2, number>;
  try {
    pack = await premierPackForCharge(admin);
  } catch (err) {
    console.error(`[${door}] prices_unavailable`, JSON.stringify({ place_id: start.placeId, error: err instanceof Error ? err.message : String(err) }));
    return json(PRICES_UNREADABLE, 503);
  }

  let offer: RefillOffer | undefined;
  let resumedFields: (twin: OpenRow) => Record<string, unknown> = () => ({});
  // MESITA-6904: with no sign-in, one open purchase per place always holds.
  const single = plans || userId === null;
  if (single) {
    // One open purchase per place, any tier (MESITA-5893): an earlier one is
    // resumed, waited for, or cleared when it ended. A resumed start answers
    // what a new one would: the notice of this plan and the row's own price.
    const priced = plans ? await refillOffer(admin, start.placeId, start.tier, check, pack) : null;
    const notice = priced?.ok ? (upgradeNotice(priced.offer) ?? refillNotice(check, start.tier)) : refillNotice(check, start.tier);
    resumedFields = (twin: OpenRow) => ({ ...(notice ? { notice } : {}), ...resumedPartnerFields(twin, partner) });
    const nowMs = Date.now();
    for (const twin of await openPurchases(admin, start.placeId, livemode)) {
      const answer = await twinAnswer(admin, stripe, twin, userId, nowMs, true, { tier: start.tier, code }, resumedFields);
      if (answer !== "clear") return answer;
    }
    if (priced && !priced.ok) return refused(priced.code);
    if (priced) offer = priced.offer;
  }

  // 20% off what the server named, the whole payment (MESITA-5752).
  const price = partnerPrice(offer ? offer.amount_cents : pack[start.tier], code);
  // MESITA-6375: what the purchase charges.
  console.log(`[${door}] priced`, JSON.stringify({
    place_id: start.placeId,
    tier: start.tier,
    kind: offer?.kind ?? "pack",
    list_cents: price.list_cents,
    charge_cents: price.charge_cents,
  }));
  if (code && price.charge_cents < (MIN_CHARGE_CENTS[PREMIER_CURRENCY] ?? 0)) {
    return json({ ok: false, code: "below_minimum", error: "This amount is below Stripe's minimum charge." });
  }

  const { data: row, error: insertErr } = await insertRefillPurchase(admin, {
    consumer_id: userId,
    place_id: start.placeId,
    tier: start.tier,
    days: offer ? offer.days : REFILL_PACK_DAYS,
    amount_cents: price.charge_cents,
    currency: PREMIER_CURRENCY,
    livemode,
    ...(offer ? { kind: offer.kind } : {}),
    ...(code ? { partner_code: code, list_amount_cents: price.list_cents, discount_cents: price.discount_cents } : {}),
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
      const answer = await twinAnswer(admin, stripe, others[0], userId, Date.now(), false, { tier: start.tier, code }, resumedFields);
      return answer === "clear" ? refused("in_progress", 409) : answer;
    }
  }

  try {
    const customer = user ? await ensureCustomer(admin, stripe, user.id, user.email ?? null, livemode) : null;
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
        returnUrl: start.returnUrl,
        nowSec: Math.floor(Date.now() / 1000),
        packCents: pack,
        ...(offer ? { offer } : {}),
        ...(code ? { price } : {}),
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
        return json({ ok: true, url: session.url, ...(notice ? { notice } : {}), ...partnerAnswerFields(partner, price) });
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
export function premierNotAvailable(): Response {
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

  return await startRefill(ctx, start, money ?? envStripe(), "business-premier-start");
}

// ── The door with no sign-in: consumer-premier-anonymous-start (MESITA-6904) ─

/** Is this the place's Upgrade page on mesita.ai, where Checkout sends the
 *  buyer back? A Mesita address (isAllowedReturnUrl) whose path is
 *  /place/<slug or id>/upgrade. Pure. */
export function isWebUpgradePageUrl(raw: string): boolean {
  if (!isAllowedReturnUrl(raw)) return false;
  return /^\/place\/[^/]+\/upgrade\/?$/.test(new URL(raw).pathname);
}

/** The address's start slot: Creation's starts per address per hour, the
 *  same count the anonymous Add a place spends (one address opens that many
 *  Checkouts an hour on the web, whatever they sell). False past it. */
async function takeAddressSlot(admin: SupabaseClient, serviceKey: string, address: string): Promise<boolean> {
  const config = await loadEnrichmentConfigStrict(admin);
  return await supabasePlaceCreateDb(admin).ipTake(await ipKeyOf(serviceKey, address), config.enrichConsumerCreateStartsPerIpHour);
}

/** consumer-premier-anonymous-start past the door: a year of Premier for a
 *  place nobody owns, with no sign-in. Body { place_id, return_url,
 *  partner_code? }: never a tier, a price or a kind (the tier is Premier).
 *  return_url must be the place's Upgrade page on mesita.ai. The caller's
 *  address must be known and takes one start slot before any read. Then the
 *  very start the guest's door runs, with no payer. */
export async function startAnonymousRefill(
  ctx: OpenRequest & { req: Request },
  body: Record<string, unknown>,
  money?: RefillStripe,
  takeSlot: (admin: SupabaseClient, serviceKey: string, address: string) => Promise<boolean> = takeAddressSlot,
): Promise<Response> {
  const { admin, env, req } = ctx;
  const parsed = parseRefillStart({ place_id: body.place_id, tier: 1, return_url: body.return_url, partner_code: body.partner_code });
  if (!parsed.ok) return json({ ok: false, code: parsed.code, error: parsed.error }, 400);
  if (!isWebUpgradePageUrl(parsed.start.returnUrl)) {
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
  return await startRefill({ admin, user: null }, parsed.start, money ?? envStripe(), ANONYMOUS_DOOR);
}

const ANONYMOUS_DOOR = "consumer-premier-anonymous-start";
