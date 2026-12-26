// Saved cards (MESITA-3523): the Wallet's Money rail lists the guest's cards
// and leads with Add.
//
// The card lives on Mesita's own Stripe account, on the guest's one platform
// customer (consumer_stripe_customers, one per guest and mode; Premier's renewal
// card sits on the same customer). Charges are direct charges on each
// place's connected account (docs/credits/README.md, MESITA-3280 answer 6), so a
// card saved here is cloned to a place's account before it pays there; that
// step is its own issue. Add is a SetupIntent the app confirms with Stripe's
// Payment Element inside its own sheet (MESITA-4065: no Stripe page; Mesita
// never sees the number). The list and the remove read Stripe itself: no
// card row is stored in Postgres.
//
// Nothing renews on a saved card (MESITA-5423: a place is never billed),
// so no card is ever "in use": a remove refuses only a card that is not the
// caller's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { ensureCustomer, readCustomer } from "../consumers/stripe-customer.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import {
  paymentsLivemode,
  paymentsPublishableKey,
  paymentsStripeKey,
  type StripeCall,
  StripeError,
  stripeClient,
} from "../integrations/stripe/stripe.ts";

export type SavedCard = {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
};

/** How many cards one guest may save: three (Pato, 2026-11-21, MESITA-4590,
 *  picked "Allow up to 3 cards" so Payment methods adds and removes on the
 *  page). Guests who saved more before keep them. Loyalty (Credits) Cards
 *  have no limit. */
export const MAX_CARDS = 3;
/** How many cards one read lists. More than MAX_CARDS, so a guest who saved
 *  more before the limit (up to ten, MESITA-3749) still sees, pays with and
 *  removes every one. */
const LIST_LIMIT = 10;

export function cardOf(pm: Record<string, unknown>): SavedCard | null {
  const id = typeof pm.id === "string" ? pm.id : null;
  const card = (pm.card ?? null) as Record<string, unknown> | null;
  if (!id || !card) return null;
  return {
    id,
    brand: typeof card.brand === "string" ? card.brand : "card",
    last4: typeof card.last4 === "string" ? card.last4 : "",
    exp_month: Number(card.exp_month) || 0,
    exp_year: Number(card.exp_year) || 0,
  };
}

/** The guest's cards on their platform customer, newest first (Stripe's
 *  order). A customer Stripe does not know reads as no cards. */
export async function listCards(stripe: StripeCall, customer: string): Promise<SavedCard[]> {
  let res: Record<string, unknown>;
  try {
    res = await stripe("GET", `customers/${encodeURIComponent(customer)}/payment_methods`, {
      type: "card",
      limit: LIST_LIMIT,
    });
  } catch (err) {
    if (err instanceof StripeError && err.code === "resource_missing") return [];
    throw err;
  }
  const data = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
  return data.map((pm) => cardOf(pm)).filter((c): c is SavedCard => c !== null);
}

/** The guest's default way to pay (MESITA-4502 column, read since
 *  MESITA-4526): card, apple_pay or google_pay. Null means never chosen,
 *  which reads as the saved card when one exists. */
export type PayMethod = "card" | "apple_pay" | "google_pay";

/** A stored value as a PayMethod; anything else is null. */
export function payMethodOf(value: unknown): PayMethod | null {
  return value === "card" || value === "apple_pay" || value === "google_pay" ? value : null;
}

/** consumers.pay_method for one guest. A failed read is null (the default
 *  then falls back to the card) and is logged, never thrown. */
export async function readPayMethod(admin: SupabaseClient, consumerId: string): Promise<PayMethod | null> {
  const { data, error } = await admin.from("consumers").select("pay_method").eq("id", consumerId).maybeSingle();
  if (error) {
    console.error("[readPayMethod]", JSON.stringify({ error: error.message }));
    return null;
  }
  return payMethodOf((data as { pay_method?: unknown } | null)?.pay_method);
}

/** The guest's saved cards for the Wallet's one read (MESITA-3814,
 *  consumer-wallet-get `with_cards`): [] with no customer yet, null when
 *  Stripe is off or failed (the Wallet says the cards couldn't load and
 *  still shows the money). Never throws. */
export async function readSavedCards(admin: SupabaseClient, consumerId: string, livemode: boolean): Promise<SavedCard[] | null> {
  try {
    const customer = await readCustomer(admin, consumerId, livemode);
    if (!customer) return [];
    const key = paymentsStripeKey();
    if (!key) return null;
    return await listCards(stripeClient(key), customer);
  } catch (err) {
    console.error("[readSavedCards]", JSON.stringify({ error: errorMessage(err) }));
    return null;
  }
}

/** Whether one more card may be saved (MESITA-3749: three). The app checks
 *  this before it asks for a SetupIntent; the add-card EF answers 409
 *  `too_many` from the same rule. */
export function addCardCheck(saved: number): { ok: true } | { ok: false; status: 409; code: "too_many"; max: number; error: string } {
  if (saved >= MAX_CARDS) return { ok: false, status: 409, code: "too_many", max: MAX_CARDS, error: `You can save up to ${MAX_CARDS} cards` };
  return { ok: true };
}

/** The SetupIntent that saves one card on the guest's platform customer
 *  (MESITA-4065). `off_session`: the card is later copied to a place's
 *  account and charged there without the guest present. Cards only. */
export function cardSetupIntentParams(args: { customer: string; consumerId: string }): Record<string, unknown> {
  return {
    customer: args.customer,
    usage: "off_session",
    payment_method_types: ["card"],
    metadata: { mesita_kind: "wallet_card", consumer_id: args.consumerId },
  };
}

type RemoveRefusal = { ok: false; status: 404; code: "not_found"; error: string };

/** Whether a remove may detach this card: it must be on the caller's own
 *  customer (a payment method id from the browser is never trusted). No card
 *  is in use: nothing renews on a saved card (MESITA-5423), and Pro is paid
 *  by its own Checkout (MESITA-6161 decision). */
export function removeCheck(
  pm: Record<string, unknown> | null,
  customer: string | null,
): { ok: true } | RemoveRefusal {
  const owner = pm ? (typeof pm.customer === "string" ? pm.customer : (pm.customer as { id?: string } | null)?.id ?? null) : null;
  if (!pm || !customer || owner !== customer) {
    return { ok: false, status: 404, code: "not_found", error: "That card is not saved on your account" };
  }
  return { ok: true };
}

// ─── The three card functions (consumer-card-add, -remove, consumer-cards-list) ───

/** The signed-in guest a card function acts for: the door's context. */
type CardGuest = Pick<UserRequest, "admin" | "user">;

/** 503: Stripe keys are missing for the payments mode. */
function paymentsUnavailable(): Response {
  return json({ ok: false, code: "payments_unavailable", error: "Cards are not available right now" }, 503);
}

/** consumer-card-add: a SetupIntent on the guest's platform customer (made
 *  once), refused at MAX_CARDS. The client secret is never logged. */
export async function addCard(ctx: CardGuest): Promise<Response> {
  const { admin, user } = ctx;
  const livemode = paymentsLivemode();
  const key = paymentsStripeKey();
  const publishableKey = paymentsPublishableKey(livemode);
  if (!key || !publishableKey) {
    return paymentsUnavailable();
  }
  const userId = user.id;
  const stripe = stripeClient(key);
  try {
    const customer = await ensureCustomer(admin, stripe, userId, user.email ?? null, livemode);
    const check = addCardCheck((await listCards(stripe, customer)).length);
    if (!check.ok) return json(check, check.status);
    const si = await stripe("POST", "setup_intents", cardSetupIntentParams({ customer, consumerId: userId }));
    const secret = typeof si.client_secret === "string" ? si.client_secret : null;
    const id = typeof si.id === "string" ? si.id : null;
    if (!secret || !id) throw new Error("setup_intent: no client_secret");
    console.log("[consumer-card-add]", JSON.stringify({ outcome: "setup_intent", setup_intent_id: id, livemode }));
    return json({ ok: true, client_secret: secret, publishable_key: publishableKey, setup_intent_id: id, test_mode: !livemode });
  } catch (err) {
    const ref = crypto.randomUUID();
    console.error("[consumer-card-add]", JSON.stringify({ outcome: "setup_failed", ref, error: errorMessage(err) }));
    return json({ ok: false, code: "setup_failed", ref, error: "Couldn't open the card form. Try again." }, 502);
  }
}

/** consumer-card-remove: detaches `pmId` if it is on the caller's own
 *  customer. A card already gone answers ok. */
export async function removeCard(ctx: CardGuest, pmId: string): Promise<Response> {
  const { admin, user } = ctx;
  const key = paymentsStripeKey();
  if (!key) return paymentsUnavailable();
  const userId = user.id;
  const livemode = paymentsLivemode();
  const stripe = stripeClient(key);
  try {
    const customer = await readCustomer(admin, userId, livemode);
    let pm: Record<string, unknown> | null = null;
    try {
      pm = await stripe("GET", `payment_methods/${encodeURIComponent(pmId)}`);
    } catch (err) {
      if (!(err instanceof StripeError && err.code === "resource_missing")) throw err;
    }
    // Already detached (no customer) and once ours: nothing left to do.
    if (pm && pm.customer === null) return json({ ok: true });
    const check = removeCheck(pm, customer);
    if (!check.ok) return json({ ok: false, code: check.code, error: check.error }, check.status);
    await stripe("POST", `payment_methods/${encodeURIComponent(pmId)}/detach`);
    console.log("[consumer-card-remove]", JSON.stringify({ outcome: "removed", livemode }));
    return json({ ok: true });
  } catch (err) {
    console.error("[consumer-card-remove]", JSON.stringify({ error: errorMessage(err) }));
    return json({ ok: false, code: "remove_failed", error: "Couldn't remove the card. Try again." }, 502);
  }
}

/** consumer-cards-list: the guest's saved cards and default way to pay. No
 *  customer yet answers an empty list before the Stripe key is looked at. */
export async function listGuestCards(ctx: CardGuest): Promise<Response> {
  const { admin, user } = ctx;
  const userId = user.id;
  const livemode = paymentsLivemode();
  const publishable_key = paymentsPublishableKey(livemode);

  const payMethodRead = readPayMethod(admin, userId);
  const customer = await readCustomer(admin, userId, livemode);
  if (!customer) return json({ ok: true, test_mode: !livemode, cards: [], publishable_key, pay_method: await payMethodRead });
  const key = paymentsStripeKey();
  if (!key) return paymentsUnavailable();
  try {
    const cards = await listCards(stripeClient(key), customer);
    return json({ ok: true, test_mode: !livemode, cards, publishable_key, pay_method: await payMethodRead });
  } catch (err) {
    console.error("[consumer-cards-list]", JSON.stringify({ error: errorMessage(err) }));
    return json({ ok: false, code: "cards_failed", error: "Couldn't load your cards" }, 502);
  }
}
