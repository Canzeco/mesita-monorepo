// The guest's own places as Mesita Wallet draws them
// (consumer-my-places-list, MESITA-8062): per place, what they hold there and
// which actions are on.
//
// A FAILED READ NEVER READS AS LOST MONEY, AND NEVER COSTS THE LIST FOR LESS
// (MESITA-8189). Which places, their rows, the balance and what is owed back
// have no true fallback: one of them failing fails the answer, and the error
// names it. Every other read only turns a button on or picks a colour: when it
// fails the button is off, the failure is logged and the list still answers.
//
// The rules are the other doors' own, never copies of them: which places
// (guest_own_places), the balance (wallet_balances), what is owed back
// (readLockedCredit), Pay Bill (checkoutOk), Buy (listRowMoney and guestSell,
// through withVouchersUpTo), sending (sendingOn), Reserve (isReservable).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { checkoutOk } from "../bills/pay-places.ts";
import { payBillOffBy } from "../bills/pay-bill-refusals.ts";
import { commerceActivePlaces } from "../business/commerce-accounts.ts";
import { withVouchersUpTo } from "../business/payments-list-row.ts";
import { errorMessage } from "../core/errors.ts";
import { chunked, ID_CHUNK } from "../core/postgrest.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../integrations/stripe/stripe.ts";
import { type CardColor, cardColorOf } from "../places/card-colors.ts";
import { GUEST_VISIBLE_STATE, readPlaces } from "../places/place-read.ts";
import { isListed, isReservable, type ListedRow, type ReservableRow } from "../reservations/place-reservable.ts";
import { readLockedCredit } from "../wallet/locked-credit.ts";
import { type MoneyConfig, readMoneyConfig, sendingOn } from "../wallet/money-config.ts";
import { MONEY_CURRENCY } from "../wallet/money.ts";
import { guestSell } from "../wallet/vouchers.ts";
import { type OpenPurchase, settleAll } from "../wallet/wallet.ts";
import { type OwnPlace, readOwnPlaces } from "./own.ts";

/** The most places one answer holds: the ones with credit first, then the last used. */
export const MY_PLACES_MAX = 200;
/** How long one read waits on Stripe for every open purchase together (the Wallet's own). */
const SETTLE_BUDGET_MS = 3000;

export type MyPlace = {
  place_id: string;
  name: string | null;
  photo_url: string | null;
  /** One of CARD_COLORS (MESITA-8097). */
  card_color: CardColor;
  currency: string;
  /** Everything held there: what can be spent now and what is on its way. */
  credits_cents: number;
  spendable_cents: number;
  pending_cents: number;
  /** Credit locked by an ended Partner account, until its money is sent. */
  refund_cents: number;
  // The visits card's fields, always empty: Rewards is gone, and app builds of
  // 2026-12-26 to 2026-12-30 still read them (MESITA-8189).
  visits: null;
  visits_goal: null;
  reward_line: null;
  card_owed: false;
  can_remove: boolean;
  pay_bill: boolean;
  buy: boolean;
  gift: boolean;
  reserve: boolean;
  last_used_at: string;
};

export type PlaceFacts = { id: string; name: string | null; profile_photo: string | null; currency: string | null } & ListedRow & ReservableRow;
export type BalanceFacts = { place_id: string; currency: string; spendable_cents: number; available_cents: number; pending_cents: number };

export type ListFacts = {
  own: OwnPlace[];
  places: PlaceFacts[];
  balances: BalanceFacts[];
  refunds: { place_id: string; currency: string; amount_cents: number }[];
  /** place_settings' Pay Bill switch and card colour, by place. */
  settings: Map<string, { admin_pay_off?: unknown; card_color?: unknown }>;
  /** Places whose Partner account is active. */
  commerce: Set<string>;
  /** Places that sell a voucher now. */
  selling: Set<string>;
  sending: boolean;
};

/** Which places one answer holds: every one, or the first `max` with the ones
 *  holding credit first, so a cut list never hides money. The order stays the
 *  last used first. Pure. */
export function keepPlaces(own: OwnPlace[], holding: Set<string>, max = MY_PLACES_MAX): OwnPlace[] {
  if (own.length <= max) return own;
  const kept = new Set([...own.filter((o) => holding.has(o.place_id)), ...own.filter((o) => !holding.has(o.place_id))].slice(0, max));
  return own.filter((o) => kept.has(o));
}

/** The rows, last used first. Throws when an own place has no place row: a
 *  place missing from the list is money missing from it. Pure. */
export function myPlaces(f: ListFacts): MyPlace[] {
  const places = new Map(f.places.map((p) => [p.id, p]));
  return f.own.map((own) => {
    const id = own.place_id;
    const place = places.get(id);
    if (!place) throw new Error(`places: ${id} is the guest's own and was not read`);
    // A place has one currency. Credit left in an older one shows only while
    // there is none in today's.
    const stored = (place.currency ?? MONEY_CURRENCY).toLowerCase();
    const at = <T extends { place_id: string; currency: string }>(rows: T[]) => rows.filter((r) => r.place_id === id);
    const held = at(f.balances);
    const owed = at(f.refunds);
    const currency = [...held, ...owed].some((r) => r.currency === stored) ? stored : held[0]?.currency ?? owed[0]?.currency ?? stored;
    const b = held.find((r) => r.currency === currency);
    const spendable = Number(b?.spendable_cents ?? 0);
    return {
      place_id: id,
      name: place.name,
      photo_url: place.profile_photo,
      card_color: cardColorOf(f.settings.get(id)?.card_color),
      currency,
      credits_cents: Number(b?.available_cents ?? 0) + Number(b?.pending_cents ?? 0),
      spendable_cents: spendable,
      pending_cents: Number(b?.pending_cents ?? 0),
      refund_cents: owed.filter((r) => r.currency === currency).reduce((sum, r) => sum + r.amount_cents, 0),
      visits: null,
      visits_goal: null,
      reward_line: null,
      card_owed: false,
      can_remove: own.kept === null,
      pay_bill: checkoutOk(place.state === GUEST_VISIBLE_STATE, payBillOffBy(f.settings.get(id)), f.commerce.has(id)),
      buy: place.state === GUEST_VISIBLE_STATE && f.selling.has(id),
      gift: f.sending && spendable > 0,
      reserve: isListed(place) && isReservable(place),
      last_used_at: own.last_used_at,
    };
  });
}

/** A read whose failure names its half. */
async function half<T>(name: string, read: PromiseLike<T>): Promise<T> {
  try {
    return await read;
  } catch (err) {
    throw new Error(`${name}: ${errorMessage(err)}`);
  }
}

/** A read that only turns a button on or picks a colour: a failure is logged
 *  and answers null, never the end of the list. */
async function soft<T>(name: string, read: PromiseLike<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    console.error("[consumer-my-places-list]", JSON.stringify({ code: "soft_read_failed", half: name, error: errorMessage(err) }));
    return null;
  }
}

type Rows = PromiseLike<{ data: unknown; error: { message: string } | null }>;
async function rowsOf<T>(name: string, read: Rows): Promise<T[]> {
  const { data, error } = await read;
  if (error) throw new Error(`${name}: ${error.message}`);
  return (data ?? []) as T[];
}

/** Rows by place id, at most ID_CHUNK ids a request. */
async function byPlace<T>(name: string, ids: string[], read: (some: string[]) => Rows): Promise<T[]> {
  return (await Promise.all(chunked(ids, ID_CHUNK).map((some) => rowsOf<T>(name, read(some))))).flat();
}

/** What Stripe has not answered yet is asked now, as the Wallet does, so the
 *  balance the guest reads is the paid one. A slow Stripe leaves it pending. */
async function settleOpen(admin: SupabaseClient, userId: string, livemode: boolean): Promise<void> {
  const key = paymentsStripeKey();
  if (!key) return;
  const open = await rowsOf<OpenPurchase>(
    "purchases",
    admin.from("wallet_purchases")
      .select("id, stripe_checkout_session_id, stripe_account_id, created_at, voucher, stripe_payment_intent_id")
      .eq("consumer_id", userId).eq("livemode", livemode).in("status", ["opening", "open"])
      .order("created_at", { ascending: true }).limit(20),
  );
  if (open.length) await settleAll(admin, stripeClient(key), open, Date.now(), SETTLE_BUDGET_MS);
}

/** The whole answer's rows. Throws, naming the half that failed, only when
 *  what the guest holds could not be read. */
export async function readMyPlaces(admin: SupabaseClient, userId: string): Promise<MyPlace[]> {
  const livemode = paymentsLivemode();
  // Not asked: the purchase stays pending, as with a slow Stripe.
  await soft("purchases", settleOpen(admin, userId, livemode));

  const [all, balances, refunds, config] = await Promise.all([
    readOwnPlaces(admin, userId, livemode),
    rowsOf<BalanceFacts>("balances", admin.rpc("wallet_balances", { p_consumer_id: userId, p_livemode: livemode })),
    half("refunds", readLockedCredit(admin, userId, livemode)),
    soft<MoneyConfig>("money_config", readMoneyConfig(admin)),
  ]);
  if (all.length === 0) return [];
  const holding = new Set([
    ...balances.filter((b) => Number(b.available_cents) + Number(b.pending_cents) > 0).map((b) => b.place_id),
    ...refunds.map((r) => r.place_id),
  ]);
  const own = keepPlaces(all, holding);
  if (own.length < all.length) console.error("[consumer-my-places-list]", JSON.stringify({ code: "list_cut", own: all.length, shown: own.length }));
  const ids = own.map((o) => o.place_id);

  const [places, settings, commerce, rows] = await Promise.all([
    byPlace<PlaceFacts>("places", ids, (some) => readPlaces(admin, "id, name, profile_photo, currency, state, closed_at, reservations_enabled, reservation_target, phone").in("id", some)),
    soft("place_settings", byPlace<{ place_id: string; admin_pay_off?: unknown; card_color?: unknown }>("place_settings", ids, (some) => admin.from("place_settings").select("place_id, admin_pay_off, card_color").in("place_id", some))),
    soft("commerce", commerceActivePlaces(admin, livemode)),
    soft("vouchers", withVouchersUpTo(admin, ids.map((id) => ({ id })))),
  ]);

  return myPlaces({
    own,
    places,
    balances,
    refunds,
    settings: new Map((settings ?? []).map((s) => [s.place_id, s])),
    // Pay Bill needs both its switch and the account: either unread is off.
    commerce: (settings && commerce) ?? new Set(),
    selling: new Set((rows ?? []).filter((r) => r.vouchers_on_sale && guestSell(r.offers.sell).length > 0).map((r) => r.id)),
    sending: config !== null && sendingOn(config, livemode),
  });
}
