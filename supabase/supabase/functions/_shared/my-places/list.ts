// The guest's own places as Mesita Mini's Wallet draws them
// (consumer-my-places-list, MESITA-8062): per place, what they hold there and
// which actions are on.
//
// ONE FAILED HALF FAILS THE WHOLE: a list without a place, or with a zero
// where there is credit, reads as lost money. So nothing here falls back; the
// error names the half that failed and the door logs it. The one softer read
// is `buy`: withVouchersUpTo reads a failure as nothing for sale, which hides
// a button and no money.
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
import { type CapabilityStates, readCapabilitiesStrict } from "../core/capabilities.ts";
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
  /** Credit locked by an ended Merchant account, until its money is sent. */
  refund_cents: number;
  /** Null with no visits card there. */
  visits: number | null;
  visits_goal: number | null;
  reward_line: string | null;
  /** A full card: the reward is owed. */
  card_owed: boolean;
  can_remove: boolean;
  pay_bill: boolean;
  buy: boolean;
  gift: boolean;
  reserve: boolean;
  last_used_at: string;
};

export type PlaceFacts = { id: string; name: string | null; profile_photo: string | null; currency: string | null } & ListedRow & ReservableRow;
export type BalanceFacts = { place_id: string; currency: string; spendable_cents: number; available_cents: number; pending_cents: number };
export type CardFacts = { place_id: string; visits: number; visits_to_fill: number; full_at: string | null; left_at: string | null };

export type ListFacts = {
  own: OwnPlace[];
  places: PlaceFacts[];
  balances: BalanceFacts[];
  refunds: { place_id: string; currency: string; amount_cents: number }[];
  cards: CardFacts[];
  rewardLines: Map<string, string | null>;
  /** place_settings' Pay Bill switch and card colour, by place. */
  settings: Map<string, { admin_pay_off?: unknown; card_color?: unknown }>;
  /** Places whose Merchant account is active. */
  commerce: Set<string>;
  /** Places that sell a voucher now. */
  selling: Set<string>;
  sending: boolean;
  capabilities: Pick<CapabilityStates, "payments" | "reservations">;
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
  const cards = new Map(f.cards.map((c) => [c.place_id, c]));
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
    // A left card is not shown, except a full one: it is still owed.
    const card = cards.get(id);
    const shown = card && (card.left_at === null || card.full_at !== null) ? card : null;
    const spendable = Number(b?.spendable_cents ?? 0);
    const pays = f.capabilities.payments;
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
      visits: shown?.visits ?? null,
      visits_goal: shown?.visits_to_fill ?? null,
      reward_line: shown ? f.rewardLines.get(id) ?? null : null,
      card_owed: own.reasons.includes("card_owed"),
      can_remove: own.kept === null,
      pay_bill: pays && checkoutOk(place.state === GUEST_VISIBLE_STATE, payBillOffBy(f.settings.get(id)), f.commerce.has(id)),
      buy: pays && place.state === GUEST_VISIBLE_STATE && f.selling.has(id),
      gift: pays && f.sending && spendable > 0,
      reserve: f.capabilities.reservations && isListed(place) && isReservable(place),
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

/** The whole answer's rows. Throws, naming the half that failed. */
export async function readMyPlaces(admin: SupabaseClient, userId: string): Promise<MyPlace[]> {
  const livemode = paymentsLivemode();
  await settleOpen(admin, userId, livemode);

  const [all, balances, refunds, capabilities, config] = await Promise.all([
    readOwnPlaces(admin, userId, livemode),
    rowsOf<BalanceFacts>("balances", admin.rpc("wallet_balances", { p_consumer_id: userId, p_livemode: livemode })),
    half("refunds", readLockedCredit(admin, userId, livemode)),
    readCapabilitiesStrict(admin),
    half<MoneyConfig>("money_config", readMoneyConfig(admin)),
  ]);
  if (!capabilities) throw new Error("capabilities: not read");
  if (all.length === 0) return [];
  const holding = new Set([
    ...balances.filter((b) => Number(b.available_cents) + Number(b.pending_cents) > 0).map((b) => b.place_id),
    ...refunds.map((r) => r.place_id),
  ]);
  const own = keepPlaces(all, holding);
  if (own.length < all.length) console.error("[consumer-my-places-list]", JSON.stringify({ code: "list_cut", own: all.length, shown: own.length }));
  const ids = own.map((o) => o.place_id);

  const [places, cards, rewards, settings, commerce, rows] = await Promise.all([
    byPlace<PlaceFacts>("places", ids, (some) => readPlaces(admin, "id, name, profile_photo, currency, state, closed_at, reservations_enabled, reservation_target, phone").in("id", some)),
    byPlace<CardFacts>("reward_memberships", ids, (some) => admin.from("reward_memberships").select("place_id, visits, visits_to_fill, full_at, left_at").eq("consumer_id", userId).in("place_id", some)),
    byPlace<{ place_id: string; reward_line: string | null }>("place_rewards", ids, (some) => admin.from("place_rewards").select("place_id, reward_line").in("place_id", some)),
    byPlace<{ place_id: string; admin_pay_off?: unknown; card_color?: unknown }>("place_settings", ids, (some) => admin.from("place_settings").select("place_id, admin_pay_off, card_color").in("place_id", some)),
    half("commerce", commerceActivePlaces(admin, livemode)),
    half("vouchers", withVouchersUpTo(admin, ids.map((id) => ({ id })))),
  ]);

  return myPlaces({
    own,
    places,
    balances,
    refunds,
    cards,
    rewardLines: new Map(rewards.map((r) => [r.place_id, r.reward_line])),
    settings: new Map(settings.map((s) => [s.place_id, s])),
    commerce,
    selling: new Set(rows.filter((r) => r.vouchers_on_sale && guestSell(r.offers.sell).length > 0).map((r) => r.id)),
    sending: sendingOn(config, livemode),
    capabilities,
  });
}
