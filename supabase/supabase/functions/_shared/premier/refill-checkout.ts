// consumer-premier-refill-start's work past the door and the body parse
// (MESITA-5448): the checks, the purchase row and the Upgrade's Stripe Checkout.
//
// Who may buy (MESITA-5668): anyone while the place has no live owner, as a
// sponsor; once it is claimed, only that owner. Everyone else is refused
// before a purchase row or a Stripe call exists.
//
// With genesis_premier_plans on (MESITA-5703) the server names the purchase
// (new, upgrade for the difference, renew) and its amount, and a place holds
// one open purchase per tier: a second start resumes the same guest's open
// Checkout, or is refused in_progress while someone else's is open.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow, ownerOnly } from "../business/place-access.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import {
  checkRefill,
  expireOpenRefill,
  insertRefillPurchase,
  PURCHASE_COLUMNS,
  REFILL_PACK_CENTS,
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
import { boostLivemode, boostStripeKey, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "./boost-writes.ts";
import { flagOn } from "../core/flags.ts";

type Seat = Pick<ManagerRow, "consumer_id" | "role" | "revoked_at" | "expires_at">;

/** May this guest buy an Upgrade for a place with these seats? Yes while no
 *  live owner seat exists; then only the guest who holds it. A revoked or
 *  ended owner seat is no owner, an editor's seat never is, and a signed-out
 *  reader (null) may buy only where nobody owns. Pure. */
export function mayBuyRefill(seats: readonly Seat[], userId: string | null, now: number = Date.now()): boolean {
  const owners = seats.filter((r) => r.role === "owner" && isLiveManager(r, now));
  return owners.length === 0 || (userId !== null && owners.some((r) => r.consumer_id === userId));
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

const refused = (code: string, status = 200) =>
  json({ ok: false, code, error: REFILL_REFUSED[code] ?? "This place can't take an Upgrade right now." }, status);

/** A purchase row still open with no Checkout this long is a start that died
 *  before its url left: nobody can pay it, so it no longer blocks a new one. */
export const SESSIONLESS_DEAD_MS = 2 * 60 * 1000;

type OpenRow = RefillPurchase & { consumer_id: string | null };

/** The open purchases of a place's tier in this mode, oldest first. */
async function openPurchases(admin: SupabaseClient, placeId: string, tier: RefillTier, livemode: boolean): Promise<OpenRow[]> {
  const { data, error } = await admin
    .from("premier_refill_purchases")
    .select(`${PURCHASE_COLUMNS}, consumer_id`)
    .eq("place_id", placeId)
    .eq("tier", tier)
    .eq("livemode", livemode)
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(10);
  if (error) throw new Error(`open_purchases: ${error.message}`);
  return (data ?? []) as unknown as OpenRow[];
}

/** What an open purchase of the same place and tier means for a new start:
 *  `clear` (it ended: closed or settled here), a Response (resume the same
 *  guest's live Checkout, or in_progress), or `busy` when it may still be
 *  paid but cannot be resumed. `mayClear` false (the check after our own
 *  insert) never settles or expires the other row: it only answers. */
async function twinAnswer(
  admin: SupabaseClient,
  stripe: StripeCall,
  twin: OpenRow,
  userId: string,
  nowMs: number,
  mayClear: boolean,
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
    if (twin.consumer_id === userId && typeof session.url === "string") {
      return json({ ok: true, url: session.url, resumed: true });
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
  ctx: { admin: SupabaseClient; user: AuthedUser },
  start: RefillStart,
  money: RefillStripe = envStripe(),
): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user.id;

  // MESITA-5703: on, the server sells upgrades for the difference and renewals.
  const plans = await flagOn(admin, "genesis_premier_plans");

  const check = await checkRefill(admin, start.placeId, start.tier, plans ? { upgradeOk: true } : {});
  if (check.result !== "ok") return refused(check.code ?? "not_found");

  // A claimed place's plan is its owner's alone (MESITA-5668). Read last,
  // right before the first write, so a claim that landed meanwhile counts.
  if (!mayBuyRefill(await refillSeats(admin, start.placeId), userId)) return ownerOnly();

  const { stripe, livemode } = money;
  if (!stripe) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);

  let offer: RefillOffer | undefined;
  if (plans) {
    // One open purchase per place and tier: an earlier one is resumed,
    // waited for, or cleared when it ended.
    const nowMs = Date.now();
    for (const twin of await openPurchases(admin, start.placeId, start.tier, livemode)) {
      const answer = await twinAnswer(admin, stripe, twin, userId, nowMs, true);
      if (answer !== "clear") return answer;
    }
    const priced = await refillOffer(admin, start.placeId, start.tier, check);
    if (!priced.ok) return refused(priced.code);
    offer = priced.offer;
  }

  const { data: row, error: insertErr } = await insertRefillPurchase(admin, {
    consumer_id: userId,
    place_id: start.placeId,
    tier: start.tier,
    days: offer ? offer.days : REFILL_PACK_DAYS,
    amount_cents: offer ? offer.amount_cents : REFILL_PACK_CENTS[start.tier],
    currency: PREMIER_CURRENCY,
    livemode,
    ...(offer ? { kind: offer.kind } : {}),
  });
  if (insertErr || !row) return json({ ok: false, error: `purchase_insert: ${insertErr?.message ?? "no row"}` }, 500);
  const purchaseId = row.id as string;

  if (plans) {
    // Two starts at once both passed the read above. Each looks again after
    // its own insert: whoever sees another open row of the tier steps back
    // (closes its own row before any Stripe call) and answers that one. Of
    // two inserts, the later one always sees the earlier; at worst both step
    // back and the guest presses again. Never two Checkouts.
    const others = (await openPurchases(admin, start.placeId, start.tier, livemode)).filter((p) => p.id !== purchaseId);
    if (others.length > 0) {
      await expireOpenRefill(admin, purchaseId);
      const answer = await twinAnswer(admin, stripe, others[0], userId, Date.now(), false);
      return answer === "clear" ? refused("in_progress", 409) : answer;
    }
  }

  try {
    const customer = await ensureCustomer(admin, stripe, userId, user.email ?? null, livemode);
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
        return json({ ok: true, url: session.url, ...(notice ? { notice } : {}) });
      }
      if (!error) {
        // Another start expired this purchase while Stripe was slow: a payment
        // here would never be granted, so the session is closed instead.
        console.error("[consumer-premier-refill-start] purchase_no_longer_open", JSON.stringify({ purchase_id: purchaseId }));
        break;
      }
      console.error(`[consumer-premier-refill-start] session_write attempt ${attempt + 1}:`, error.message);
    }
    try {
      await stripe("POST", `checkout/sessions/${encodeURIComponent(sessionId)}/expire`);
    } catch (err) {
      console.error("[consumer-premier-refill-start] expire_failed", JSON.stringify({ purchase_id: purchaseId, session_id: sessionId, error: String(err) }));
    }
  } catch (err) {
    console.error("[consumer-premier-refill-start]", err);
  }
  await expireOpenRefill(admin, purchaseId);
  const requestId = crypto.randomUUID();
  console.error("[consumer-premier-refill-start] checkout_failed", JSON.stringify({ request_id: requestId, purchase_id: purchaseId }));
  return json({ ok: false, error: "Couldn't open checkout. Try again.", request_id: requestId }, 502);
}
