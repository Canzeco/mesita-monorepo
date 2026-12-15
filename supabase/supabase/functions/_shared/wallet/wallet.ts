// Wallet — the guest's credit at a place (MESITA-3097, on the place's own
// Stripe Connect account, MESITA-3302).
//
// A voucher purchase is one charge on the place's connected account
// (wallet_purchases.stripe_account_id): a saved-card or express
// PaymentIntent (purchase-pi.ts; a Checkout on rows before MESITA-4065),
// carrying Mesita's fee as the application fee only when
// money_config.collect_fee is on (fee.ts). Once Stripe says paid,
// wallet_credit_purchase writes its voucher and
// bonus entries (wallet_entries), Pending until available_at. The balance is
// wallet_balance(). Settlement has three paths that call the same RPCs: the
// webhook receiver (W2b), the cron (W2b) and this read-time settle, which
// runs when the guest opens the Wallet.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { tellPlace } from "../business/place-live.ts";
import { runInBackground } from "../core/background.ts";
import { sendCreditArrivedPush } from "./credit-push.ts";
import { readCheckoutSession } from "./checkout-session.ts";
import { BID_BONUS_WAIT_SEC, VOUCHER_CATALOG } from "./money.ts";
import { purchaseStore, recheckLimitAfterCredit, settlePurchaseByPaymentIntent } from "./purchase-pi.ts";
import { expireOpenPurchase } from "./purchases.ts";
import type { MoneyVoucherKey } from "./money-state.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";
import { giftTicketStatus, type TicketStatusKey, voucherTicketStatus } from "../tickets/catalog.ts";

export { classifySession } from "./checkout-session.ts";

/** Checkout stays open this long (Stripe's minimum is 30 minutes). */
export const WALLET_CHECKOUT_TTL_SEC = 31 * 60;

export type SettleOutcome = "credited" | "already_paid" | "pending" | "expired" | "mismatch";

export type OpenPurchase = {
  id: string;
  stripe_checkout_session_id: string | null;
  stripe_account_id: string;
  created_at: string;
  /** The catalog key; null on a legacy prepay. */
  voucher?: string | null;
  /** When what was paid turns Available; null credits at once. */
  available_at?: string | null;
  /** When the bonus turns Available (MESITA-5145); null: never before now
   *  + 3 hours (the RPC's own default). */
  bonus_available_at?: string | null;
  /** A voucher bought with a saved card (MESITA-3552) has a PaymentIntent
   *  and no Checkout session. */
  stripe_payment_intent_id?: string | null;
};

/** Which half of a voucher a time is for (MESITA-5145). */
export type CreditPart = "paid" | "bonus";

/** When one part of a voucher paid now turns Available (MESITA-5145): what
 *  the guest paid at once (the catalog's available_after_sec, 0), the bonus
 *  3 hours after the charge (bonus_after_sec). null for a legacy prepay or
 *  an unknown voucher (the RPC then credits what was paid at once, and never
 *  the bonus before now + 3 hours). An unknown part throws: it never falls
 *  back to the paid time. */
export function availableAtFor(voucher: string | null | undefined, nowMs: number, part: CreditPart): string | null {
  if (part !== "paid" && part !== "bonus") throw new Error(`availableAtFor: unknown part ${String(part)}`);
  // MESITA-6542: a won bid's purchase (voucher `bid`): what the guest paid at
  // once, the bonus BID_BONUS_WAIT_SEC (1 hour, MESITA-6760) after the charge.
  if (voucher === "bid") return new Date(nowMs + (part === "paid" ? 0 : BID_BONUS_WAIT_SEC) * 1000).toISOString();
  const line = voucher ? VOUCHER_CATALOG[voucher as MoneyVoucherKey] : undefined;
  if (!line) return null;
  const after = part === "paid" ? line.available_after_sec : line.bonus_after_sec;
  return new Date(nowMs + Math.max(0, after) * 1000).toISOString();
}

/** Both times of one purchase, as every settle path passes them. */
export function creditTimesFor(voucher: string | null | undefined, nowMs: number): { paid: string | null; bonus: string | null } {
  return { paid: availableAtFor(voucher, nowMs, "paid"), bonus: availableAtFor(voucher, nowMs, "bonus") };
}

/** The wallet read's settle-on-read under ONE budget: an AbortController on
 *  the Stripe fetches only (the RPC after a fetch is always awaited), so a
 *  slow Stripe never fails the read and never leaves a half-written credit.
 *  Answers each purchase's outcome and the ids still open when the budget
 *  ran out (`settling`). The receiver and the cron settle those later. */
export async function settleAll(
  admin: SupabaseClient,
  stripe: StripeCall,
  purchases: OpenPurchase[],
  nowMs: number,
  budgetMs: number,
): Promise<{ outcomes: Map<string, SettleOutcome>; settling: string[] }> {
  const outcomes = new Map<string, SettleOutcome>();
  const settling: string[] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    for (const p of purchases) {
      if (controller.signal.aborted) {
        settling.push(p.id);
        outcomes.set(p.id, "pending");
        continue;
      }
      try {
        const o = await settlePurchase(
          admin,
          stripe,
          {
            ...p,
            available_at: p.available_at ?? availableAtFor(p.voucher, nowMs, "paid"),
            bonus_available_at: p.bonus_available_at ?? availableAtFor(p.voucher, nowMs, "bonus"),
          },
          nowMs,
          { signal: controller.signal },
        );
        outcomes.set(p.id, o);
      } catch (err) {
        // Aborted or failed: the guest sees it as pending; the next read,
        // the receiver or the cron settles it.
        if (!controller.signal.aborted) console.error("[wallet] settle", p.id, String(err));
        settling.push(p.id);
        outcomes.set(p.id, "pending");
      }
    }
  } finally {
    clearTimeout(timer);
  }
  return { outcomes, settling };
}

/** Settles one open purchase against Stripe, on the purchase's own connected
 *  account. Idempotent: the RPC credits once. */
export async function settlePurchase(
  admin: SupabaseClient,
  stripe: StripeCall,
  purchase: OpenPurchase,
  nowMs: number,
  opts?: { signal?: AbortSignal },
): Promise<SettleOutcome> {
  const sessionId = purchase.stripe_checkout_session_id;
  if (!sessionId && purchase.stripe_payment_intent_id && purchase.stripe_account_id) {
    return await settlePurchaseByPaymentIntent(purchaseStore(admin), stripe, {
      id: purchase.id,
      stripe_account_id: purchase.stripe_account_id,
      stripe_payment_intent_id: purchase.stripe_payment_intent_id,
      created_at: purchase.created_at,
      available_at: purchase.available_at ?? null,
      bonus_available_at: purchase.bonus_available_at ?? null,
    }, nowMs, opts);
  }
  if (!sessionId) {
    // No session was ever stored: nothing can be paid. Past the Checkout
    // window it is closed so it stops being read.
    if (nowMs - Date.parse(purchase.created_at) > WALLET_CHECKOUT_TTL_SEC * 1000) {
      await expirePurchase(admin, purchase.id);
      return "expired";
    }
    return "pending";
  }
  const c = await readCheckoutSession(stripe, sessionId, purchase.id, undefined, {
    stripeAccount: purchase.stripe_account_id,
    signal: opts?.signal,
  });
  if (c.kind === "mismatch") {
    console.error("[wallet] session_mismatch", JSON.stringify({ purchase_id: purchase.id, session_id: sessionId }));
    return "mismatch";
  }
  if (c.kind === "pending") return "pending";
  if (c.kind === "expired") {
    await expirePurchase(admin, purchase.id);
    return "expired";
  }
  const { data, error } = await admin.rpc("wallet_credit_purchase", {
    p_purchase_id: purchase.id,
    p_payment_intent: c.paymentIntent,
    p_available_at: purchase.available_at ?? null,
    p_bonus_available_at: purchase.bonus_available_at ?? null,
  });
  if (error) throw new Error(`wallet_credit: ${error.message}`);
  const res = data as { ok?: boolean; outcome?: SettleOutcome; code?: string } | null;
  if (!res?.ok) throw new Error(`wallet_credit: ${res?.code ?? "unknown"}`);
  if (res.outcome === "already_paid") return "already_paid";
  // MESITA-5806: the place's open Monitor shows the new voucher.
  await tellPlace(admin, "voucher", purchase.id);
  // MESITA-5757: the guest's phone hears that the credit arrived.
  runInBackground(sendCreditArrivedPush(admin, res));
  await recheckLimitAfterCredit(admin, purchase.id);
  return "credited";
}

async function expirePurchase(admin: SupabaseClient, id: string): Promise<void> {
  const { error } = await expireOpenPurchase(admin, id);
  if (error) throw new Error(`wallet_expire: ${error.message}`);
}

export type Entry = {
  /** The ledger row's own id (MESITA-5989): a credit ticket's page finds its
   *  line by it, never by kind and instant. Missing on rows built in memory. */
  id?: string | null;
  place_id: string;
  kind: string;
  amount_cents: number;
  currency: string;
  created_at: string;
  /** Pending until this moment; missing reads as Available. */
  available_at?: string | null;
  /** The payment a spend belongs to (MESITA-3304): the Wallet links it to
   *  that payment's proof. */
  payment_id?: string | null;
  /** The purchase a voucher, prepay, bonus or purchase reversal belongs to
   *  (MESITA-3750): the Loyalty Card shows a voucher and its bonus as one row. */
  purchase_id?: string | null;
  /** The gift a gift_out, gift_in or gift_back belongs to (MESITA-4066): the
   *  entry page finds its gift by it, never by amount. */
  gift_id?: string | null;
  /** A cashback entry's line (MESITA-4766, MESITA-4789): welcome · returning. */
  reason?: string | null;
};

export type Balance = {
  place_id: string;
  currency: string;
  /** Everything, Available and Pending. */
  balance_cents: number;
  available_cents: number;
  pending_cents: number;
  /** What the guest can pay with now (MESITA-3304): Available minus credit
   *  held by open payments, from SQL (wallet_balances), never below zero. */
  spendable_cents: number;
  last_at: string;
  /** `available_at` rides a pending entry only (MESITA-3549): the Wallet's
   *  method sheet counts down to it; an Available entry carries null. */
  entries: Array<{
    /** The ledger row's id (MESITA-5989); null on a row built in memory. */
    id: string | null;
    kind: string;
    amount_cents: number;
    at: string;
    pending: boolean;
    available_at: string | null;
    payment_id: string | null;
    /** The purchase behind the entry (MESITA-3750); null on payment and gift rows. */
    purchase_id: string | null;
    /** The gift behind a gift line (MESITA-4066); null on every other row. */
    gift_id: string | null;
    /** A cashback entry's line (MESITA-4766); null on every other row. */
    reason: string | null;
    /** The card money returned on this entry's purchase so far (MESITA-4915);
     *  absent when none was. A reversal's own amount is the credit taken,
     *  which includes the bonus. */
    refunded_cents?: number;
  }>;
};

/** The key balancesOf and a spendable map share. */
export function balanceKey(placeId: string, currency: string): string {
  return `${placeId}:${currency}`;
}

/** One balance per (place, currency), newest activity first; entries newest
 *  first. A place whose entries sum to zero still shows (its history).
 *  `spendable` comes from SQL keyed by balanceKey; a balance it does not
 *  name can pay nothing (the hold rule lives in SQL only). */
export function balancesOf(
  entries: Entry[],
  nowMs: number = Date.now(),
  spendable: Map<string, number> = new Map(),
  refunded: Map<string, number> = new Map(),
  totals: Map<string, { available_cents: number; pending_cents: number }> = new Map(),
): Balance[] {
  const byKey = new Map<string, Balance>();
  // MESITA-6199: the totals come from SQL (wallet_balances, every ledger row),
  // never from the capped entries read, which only fills each entries list.
  const fromSql = (key: string) => totals.get(key);
  for (const e of entries) {
    const key = balanceKey(e.place_id, e.currency);
    let b = byKey.get(key);
    if (!b) {
      b = {
        place_id: e.place_id,
        currency: e.currency,
        balance_cents: 0,
        available_cents: 0,
        pending_cents: 0,
        spendable_cents: Math.max(spendable.get(key) ?? 0, 0),
        last_at: e.created_at,
        entries: [],
      };
      byKey.set(key, b);
    }
    const pending = !!e.available_at && Date.parse(e.available_at) > nowMs;
    if (!fromSql(key)) {
      b.balance_cents += e.amount_cents;
      if (pending) b.pending_cents += e.amount_cents;
      else b.available_cents += e.amount_cents;
    }
    if (e.created_at > b.last_at) b.last_at = e.created_at;
    const refundedCents = e.purchase_id ? refunded.get(e.purchase_id) : undefined;
    b.entries.push({
      id: e.id ?? null,
      kind: e.kind,
      amount_cents: e.amount_cents,
      at: e.created_at,
      pending,
      available_at: pending ? e.available_at ?? null : null,
      payment_id: e.payment_id ?? null,
      purchase_id: e.purchase_id ?? null,
      gift_id: e.gift_id ?? null,
      reason: e.reason ?? null,
      ...(refundedCents === undefined ? {} : { refunded_cents: refundedCents }),
    });
  }
  for (const [key, t] of totals) {
    const b = byKey.get(key);
    if (b) {
      b.available_cents = t.available_cents;
      b.pending_cents = t.pending_cents;
      b.balance_cents = t.available_cents + t.pending_cents;
    }
  }
  const out = [...byKey.values()];
  for (const b of out) b.entries.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  out.sort((x, y) => (x.last_at < y.last_at ? 1 : x.last_at > y.last_at ? -1 : 0));
  return out;
}

// ── The catalog status of the ticket behind an entry (MESITA-5545) ─────────

/** A voucher's or a gift's status from the ticket catalog. */
type WalletTicketStatus = TicketStatusKey<"voucher"> | TicketStatusKey<"gift">;

/** What the catalog's voucher mapper reads of a wallet_purchases row. */
export type PurchaseStatusRow = { id: string; status: string; dispute_status?: string | null; paid_at?: string | null };

/** The catalog status of every purchase and gift given, by its id (both are
 *  uuids, so one map holds them). Only the catalog's mappers decide
 *  (_shared/tickets/catalog.ts); a stored status they do not know has no
 *  key here. A purchase's bonus time is its bonus entry's `available_at`. */
export function ticketStatusesOf(
  purchases: PurchaseStatusRow[],
  gifts: Array<{ id: string; status: string }>,
  entries: Array<Pick<Entry, "kind" | "amount_cents" | "purchase_id" | "available_at">>,
  nowMs: number,
): Map<string, WalletTicketStatus> {
  const bonusAt = new Map<string, string>();
  for (const e of entries) {
    if (e.kind === "bonus" && e.amount_cents > 0 && e.purchase_id && e.available_at) bonusAt.set(e.purchase_id, e.available_at);
  }
  const out = new Map<string, WalletTicketStatus>();
  for (const p of purchases) {
    const s = voucherTicketStatus({ ...p, bonus_available_at: bonusAt.get(p.id) ?? null }, nowMs);
    if (s) out.set(p.id, s);
  }
  for (const g of gifts) {
    const s = giftTicketStatus(g);
    if (s) out.set(g.id, s);
  }
  return out;
}

/** A balance entry with `ticket_status`: its purchase's voucher status or its
 *  gift's status; null on a line that belongs to neither (a payment, a
 *  cashback) or whose ticket was not read. */
export function withTicketStatus<E extends { purchase_id: string | null; gift_id: string | null }>(
  entry: E,
  statuses: Map<string, WalletTicketStatus>,
): E & { ticket_status: WalletTicketStatus | null } {
  const id = entry.purchase_id ?? entry.gift_id;
  return { ...entry, ticket_status: (id ? statuses.get(id) : undefined) ?? null };
}

// ── Place reads (through the shared place reader, MESITA-5450) ─────────────

export type VoucherPlace = {
  id: string;
  name: string | null;
  state: string | null;
  currency: string | null;
  /** The Premier tier, the red mark beside the name on a Pay proof (MESITA-3539). */
  boost_tier?: number | null;
  /** The round photo (the view's profile_photo: the owner's pick, else the
   *  cover), the Visit ticket's mark (MESITA-6055). */
  photo?: string | null;
};

/** The place a guest buys a voucher at: its name for the receipt, its state,
 *  its currency and its round photo. */
export async function readVoucherPlace(
  admin: SupabaseClient,
  placeId: string,
): Promise<{ ok: true; place: VoucherPlace | null } | { ok: false; error: string }> {
  const { data, error } = await readPlaces(admin, "id, name, state, currency, boost_tier, profile_photo")
    .eq("id", placeId)
    .maybeSingle();
  if (error) return { ok: false, error: `place_read: ${error.message}` };
  if (!data) return { ok: true, place: null };
  const { profile_photo, ...row } = data as VoucherPlace & { profile_photo?: string | null };
  return { ok: true, place: { ...row, photo: profile_photo ?? null } };
}

/** A Wallet card's place. `boost_tier` is Premier's stored tier (the red
 *  mark); `mesita_pay` (the green mark, moneyState's rule) is added by
 *  consumer-wallet-get from the place's switches and account
 *  (MESITA-3514), so the Wallet reads no catalog. */
type WalletPlace = {
  id: string;
  slug: string | null;
  name: string | null;
  photo: string | null;
  boost_tier: number;
  mesita_pay: boolean;
};

/** The places a guest holds money at. A balance outlives a place's listing,
 *  so the service role reads them, not the guest-visible catalog. */
export async function readWalletPlaces(
  admin: SupabaseClient,
  ids: string[],
): Promise<{ ok: true; places: Map<string, WalletPlace> } | { ok: false; error: string }> {
  const places = new Map<string, WalletPlace>();
  if (ids.length === 0) return { ok: true, places };
  const { data, error } = await readPlaces(admin, "id, slug, name, profile_photo, boost_tier")
    .in("id", ids);
  if (error) return { ok: false, error: `places: ${error.message}` };
  // The round photo is the profile picture (MESITA-3528): the view answers
  // the owner's pick, else the cover.
  // mesita_pay starts false; the EF sets it from the switches it reads.
  for (const p of (data ?? []) as Array<{ id: string; slug: string | null; name: string | null; profile_photo: string | null; boost_tier: number | null }>) {
    places.set(p.id, {
      id: p.id,
      slug: p.slug,
      name: p.name,
      photo: p.profile_photo ?? null,
      boost_tier: typeof p.boost_tier === "number" ? p.boost_tier : 0,
      mesita_pay: false,
    });
  }
  return { ok: true, places };
}
