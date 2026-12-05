// consumer-premier-refill-start's work past the door and the body parse
// (MESITA-5448): the checks, the purchase row and the Upgrade's Stripe Checkout.
//
// Who may buy (MESITA-5668): anyone while the place has no live owner, as a
// sponsor; once it is claimed, only that owner. Everyone else is refused
// before a purchase row or a Stripe call exists.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import type { AuthedUser } from "../core/auth.ts";
import { isLiveManager, MANAGER_COLUMNS, type ManagerRow, ownerOnly } from "../business/place-access.ts";
import { PREMIER_CURRENCY } from "./boost.ts";
import {
  checkRefill,
  expireOpenRefill,
  insertRefillPurchase,
  REFILL_PACK_CENTS,
  REFILL_PACK_DAYS,
  REFILL_REFUSED,
  refillCheckoutParams,
  refillNotice,
  type RefillStart,
  setRefillSession,
} from "./premier-purchase.ts";
import { boostLivemode, boostStripeKey, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { ensureCustomer } from "./boost-writes.ts";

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

/** The Checkout url (and notice), a refusal, or the 502 after cleanup. */
export async function startRefill(
  ctx: { admin: SupabaseClient; user: AuthedUser },
  start: RefillStart,
  money: RefillStripe = envStripe(),
): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user.id;

  const check = await checkRefill(admin, start.placeId, start.tier);
  if (check.result !== "ok") {
    const code = check.code ?? "not_found";
    return json({ ok: false, code, error: REFILL_REFUSED[code] ?? "This place can't take an Upgrade right now." });
  }

  // A claimed place's plan is its owner's alone (MESITA-5668). Read last,
  // right before the first write, so a claim that landed meanwhile counts.
  if (!mayBuyRefill(await refillSeats(admin, start.placeId), userId)) return ownerOnly();

  const { stripe, livemode } = money;
  if (!stripe) return json({ ok: false, code: "stripe_unavailable", error: REFILL_REFUSED.stripe_unavailable }, 503);

  const { data: row, error: insertErr } = await insertRefillPurchase(admin, {
    consumer_id: userId,
    place_id: start.placeId,
    tier: start.tier,
    days: REFILL_PACK_DAYS,
    amount_cents: REFILL_PACK_CENTS[start.tier],
    currency: PREMIER_CURRENCY,
    livemode,
  });
  if (insertErr || !row) return json({ ok: false, error: `purchase_insert: ${insertErr?.message ?? "no row"}` }, 500);
  const purchaseId = row.id as string;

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
      }),
      { idempotencyKey: `refill-checkout:${purchaseId}` },
    );
    const sessionId = String(session.id ?? "");

    // Settling finds the Checkout through this id, so a purchase without it
    // is a payment nobody can grant: retried once, then the session is
    // expired and no url is sent.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { error } = await setRefillSession(admin, purchaseId, sessionId);
      if (!error) {
        const notice = refillNotice(check, start.tier);
        return json({ ok: true, url: session.url, ...(notice ? { notice } : {}) });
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
