// Wallet — the guest's credit at each place (MESITA-3097/3098; on the
// place's own Stripe Connect account since MESITA-3302; vouchers bought
// here since MESITA-3303). Every amount and outcome comes from the server:
// this file never computes money, it only formats it. (The one display-only
// sum is lib/wallet-entries.ts: a voucher and its bonus, written by the
// server in one transaction, read as one row, MESITA-3750.)

import type { SupabaseClient } from "@supabase/supabase-js";
import { placeMoneyFrom, type PlaceMoney, type VoucherKey } from "@mesita/place-profile";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { invokeEF } from "./_invoke";
import { brandLabel, type PayMethod, type SavedCard } from "./cards";

/** The screen cache's key for the Wallet read (lib/screen-cache.ts): Me ›
 *  Tickets, a credit movement's page and the Loyalty Card share one answer, so
 *  a row tapped on any of them opens on what that screen just read
 *  (MESITA-3753). */
export const WALLET_CACHE_KEY = "activity-wallet";

export type WalletEntry = {
  kind: string;
  amount_cents: number;
  at: string;
  pending: boolean;
  /** When a pending entry turns Available (MESITA-3549); null otherwise.
   *  Absent from a server before MESITA-3549. */
  available_at?: string | null;
  /** A spend's payment (MESITA-3304): the Wallet links it to its proof. */
  payment_id?: string | null;
  /** The purchase behind a voucher, prepay, bonus or purchase reversal
   *  (MESITA-3750); null on payment and gift rows; absent from a server
   *  before MESITA-3750. */
  purchase_id?: string | null;
  /** The gift behind a gift_out, gift_in or gift_back (MESITA-4066): the
   *  entry page forwards to that gift's page. Absent before MESITA-4066. */
  gift_id?: string | null;
  /** Which line paid a `cashback` entry (MESITA-4766, MESITA-4789): welcome ·
   *  returning. Absent on other kinds and older reads. */
  reason?: string | null;
  /** Card money returned on this entry's purchase so far (MESITA-4915); a
   *  reversal's amount is the credit taken, bonus included. Absent when none
   *  was, and from an older server. */
  refunded_cents?: number;
  /** The status, from the ticket catalog, of the purchase or the gift this
   *  line belongs to (MESITA-5545); null on a line that belongs to neither.
   *  Absent from an older answer. */
  ticket_status?: string | null;
};

export type WalletBalance = {
  place_id: string;
  /** Null when the place is gone from the catalog's reach; the money stays. */
  place: {
    id: string;
    slug: string | null;
    name: string | null;
    photo: string | null;
    /** Premier's stored tier, the red mark (MESITA-3514). Absent reads 0. */
    boost_tier?: number;
    /** The green Mesita Payments mark, by the list rows' rule (MESITA-3514).
     *  Absent reads as no. */
    mesita_pay?: boolean;
  } | null;
  /** Lowercase ISO 4217 ("mxn"). */
  currency: string;
  /** Everything, Available and Pending. */
  balance_cents: number;
  available_cents: number;
  pending_cents: number;
  /** What the Pay tab can spend there now: Available minus credit held by
   *  open payments, from the server (MESITA-3304). */
  spendable_cents: number;
  /** What this guest can buy here now (MESITA-4262): the vouchers Home's
   *  offer button switches through. Absent before MESITA-4262 reads as none. */
  offers?: { sell: string[]; /** MESITA-5158: Admin › Offers' preview order. */ preview_order?: string[] | null };
  last_at: string;
  entries: WalletEntry[];
  /** The guest added this card by hand (MESITA-3582). Absent reads as no. */
  pinned?: boolean;
};

/** What happened to the Checkout the guest came back from. */
export type PrepayOutcome = "credited" | "already_paid" | "pending" | "expired" | "mismatch" | "none";

export type Wallet = {
  /** Stripe is in test mode: no real money moves (no band shows since MESITA-3732). */
  test_mode?: boolean;
  balances: WalletBalance[];
  /** Credit links the guest sent that nobody took yet (MESITA-3292): the
   *  amount is already off their balance; they can take it back. */
  sent_links?: SentLink[];
  /** Every gift the guest sent or received, newest first (MESITA-4036):
   *  Tickets' one Gifts list. Absent from an older server: reads as none. */
  gifts?: GiftTicket[];
  /** Sending credit is open here (MESITA-3292): always in test mode; live
   *  once the lawyer answers. Absent reads as no. */
  can_send?: boolean;
  outcome?: PrepayOutcome;
  /** The read ran out of time confirming a purchase with Stripe; it is
   *  confirmed on the next read or by the server on its own. */
  settling?: boolean;
  /** The guest's saved cards, only when asked `withCards` (MESITA-3814: the
   *  /wallet page paints once from one read). Null: Stripe failed, the money
   *  is still here. Absent when not asked. */
  cards?: SavedCard[] | null;
  /** The default way to pay (MESITA-4526), with `withCards` only. */
  pay_method?: PayMethod | null;
  /** MESITA-5655: the voucher ticket's no-refund statement and invoice line,
   *  { no_refund: { en, es }, invoice: { en, es } }, from
   *  money_config.checkout_copy. Read with checkoutCopyFrom; absent from an
   *  older server (the ticket prints the defaults). */
  checkout_copy?: unknown;
};

export async function apiGetWallet(
  client: SupabaseClient,
  sessionId?: string,
  opts: { withCards?: boolean } = {},
): Promise<Wallet> {
  return await invokeEF<Wallet>(client, "consumer-wallet-get", {
    ...(sessionId ? { session_id: sessionId } : {}),
    ...(opts.withCards ? { with_cards: true } : {}),
  });
}

/** The place's offer and the caller's credit there (the Vouchers tab).
 *  `inWallet` (MESITA-3582): this place's Loyalty Card is already in the
 *  signed-in caller's Wallet; undefined when signed out or unknown. */
export async function apiListVouchers(
  client: SupabaseClient,
  placeId: string,
): Promise<{ money: PlaceMoney | undefined; inWallet: boolean | undefined }> {
  const r = await invokeEF<{ money: unknown; in_wallet?: unknown }>(client, "consumer-vouchers-list", { place_id: placeId });
  return { money: placeMoneyFrom(r.money), inWallet: typeof r.in_wallet === "boolean" ? r.in_wallet : undefined };
}

/** Pins a place's Loyalty Card to the guest's Wallet with $0 (MESITA-3582).
 *  `already`: it was pinned before. */
export async function apiAddLoyaltyCard(client: SupabaseClient, placeId: string): Promise<{ already: boolean }> {
  const r = await invokeEF<{ already?: boolean }>(client, "consumer-loyalty-card-add", { place_id: placeId });
  return { already: r.already === true };
}

/** Takes a pinned $0 Loyalty Card off the guest's Wallet (MESITA-3605). The
 *  server refuses with code has_credit when the guest holds anything there. */
export async function apiRemoveLoyaltyCard(client: SupabaseClient, placeId: string): Promise<void> {
  await invokeEF<{ ok: boolean }>(client, "consumer-loyalty-card-remove", { place_id: placeId });
}

/** Whether the Wallet offers "Remove from Wallet" (MESITA-3605): a card the
 *  guest pinned that holds nothing and has no history. A card with history
 *  shows by its entries, so removing the pin would change nothing. The
 *  server checks the money again; this only decides the button. */
export function canRemoveLoyaltyCard(b: WalletBalance | null): boolean {
  if (!b || b.pinned !== true) return false;
  return (
    b.balance_cents === 0 &&
    b.available_cents === 0 &&
    b.pending_cents === 0 &&
    b.spendable_cents === 0 &&
    b.entries.length === 0
  );
}

/** What Stripe.js needs to finish a voucher paid with a saved card
 *  (MESITA-3552): the same shape as a bill's card part, so runBankCheck
 *  (lib/api/tab.ts) runs it. */
export type VoucherCardStep = {
  status: "succeeded" | "processing" | "requires_action";
  payment_intent_id: string;
  client_secret?: string;
  stripe_account?: string;
  publishable_key?: string;
};

/** Buys vouchers at a place with a SAVED CARD (MESITA-3552; required since
 *  MESITA-4065, there is no Stripe page). MESITA-3841 a basket (`items`,
 *  every voucher with its quantity) paid with ONE charge, all or nothing.
 *  The `request_id` is one per basket and card: every retry after an unknown
 *  outcome carries the same, so the server finds the same purchase and never
 *  charges twice; after a bank check it answers how the card payment ended.
 *  Refusals arrive as EFError with a code from BUY_REFUSAL. */
export async function apiBuyVoucher(
  client: SupabaseClient,
  args: {
    place_id: string;
    request_id: string;
    card_pm_id: string;
  } & { items: Array<{ voucher: VoucherKey; qty: number; expected_cents?: { price_cents: number; credit_cents: number } }> },
): Promise<{ purchase_id: string; card: VoucherCardStep; earlier?: boolean; charged_card?: ChargedCard }> {
  // `earlier` (MESITA-5848): the server resumed the guest's open purchase of
  // the same vouchers instead of opening a second one; `charged_card`
  // (MESITA-5906): the card that purchase charges, which may not be the one
  // this tap chose.
  return await invokeEF<{ purchase_id: string; card: VoucherCardStep; earlier?: boolean; charged_card?: ChargedCard }>(
    client,
    "consumer-voucher-buy",
    args,
  );
}

/** MESITA-5906: the card a resumed purchase is charged on. */
export type ChargedCard = { brand: string; last4: string };

/** "Visa ending in 4242", or null when the server named no card. */
export function chargedCardLabel(card: ChargedCard | null | undefined): string | null {
  return card && /^\d{4}$/.test(card.last4) ? `${brandLabel(card.brand)} ending in ${card.last4}` : null;
}

/** The line a tap answered by its earlier purchase says once it went
 *  through: with the card that purchase charged when the server named it. */
export function earlierPaidLine(card: ChargedCard | null | undefined): string {
  const name = chargedCardLabel(card);
  return name ? `Your earlier purchase went through on ${name}. Nothing new was charged.` : BUY_REFUSAL.earlier_paid;
}

/** Before the bank check of a resumed purchase: whose card it checks. */
export function earlierCheckLine(card: ChargedCard | null | undefined): string | null {
  const name = chargedCardLabel(card);
  return name ? `Finishing your earlier purchase on ${name}.` : null;
}

/** MESITA-4384: what the Apple Pay / Google Pay button needs, or why it
 *  stays hidden (`available: false` with the refusal's code). */
export type ExpressSetup =
  | {
    available: true;
    wallets: Array<"apple_pay" | "google_pay">;
    publishable_key: string;
    stripe_account: string;
    /** Stripe's units, exactly the PaymentIntent's amount. */
    amount_cents: number;
    currency: string;
    country: string;
    label: string;
  }
  | { available: false; code: string };

/** An express purchase's step (consumer-voucher-buy with `express`). */
export type ExpressStep =
  | { status: "succeeded"; payment_intent_id: string; pay_with: "apple_pay" | "google_pay" | "express" }
  | { status: "processing"; payment_intent_id: string }
  | {
    status: "requires_payment_method" | "requires_action";
    payment_intent_id: string;
    client_secret: string;
    stripe_account: string;
    publishable_key: string;
    amount_cents: number;
    decline_code?: string;
    error?: string;
  };

export type ExpressBasket = { place_id: string } & (
  | { voucher: VoucherKey; items?: never }
  | { items: Array<{ voucher: VoucherKey; qty: number }>; voucher?: never }
);

export async function apiExpressSetup(
  client: SupabaseClient,
  /** MESITA-4386: a bill's card part (plus tip) instead of a voucher basket. */
  args: ExpressBasket,
): Promise<ExpressSetup> {
  return await invokeEF<ExpressSetup>(client, "consumer-express-pay-setup", args);
}

/** Opens an express purchase, or (the same request_id again) reads where it
 *  stands: the browser confirms in between. */
export async function apiBuyVoucherExpress(
  client: SupabaseClient,
  args: ExpressBasket & { request_id: string },
): Promise<{ purchase_id: string; express: ExpressStep }> {
  return await invokeEF<{ purchase_id: string; express: ExpressStep }>(client, "consumer-voucher-buy", { ...args, express: true });
}

/** What the guest reads when the buy is refused, by the server's code. */
export const BUY_REFUSAL: Record<string, string> = {
  sign_in: "Sign in to buy a voucher.",
  no_account: "This place isn't taking payments yet.",
  currency_mismatch: "This place can't sell vouchers in its currency yet.",
  paused: "Voucher sales are paused for a moment. Try again later.",
  not_available: "This place doesn't sell that voucher.",
  not_yet: "This voucher isn't on sale yet.",
  needs_card_payments: "This voucher arrives with card payments.",
  welcome_used: "You already had your Welcome voucher here.",
  // MESITA-5134: Small while Welcome is unbought here; a price that moved
  // since the page drew it (the offer reloads with the new lines).
  welcome_first: "Your first one here is Welcome: +50%.",
  price_changed: "Prices here changed. Check the new amounts.",
  needs_visit: "One per visit. Pay a bill here by card to buy another.",
  // MESITA-4641: a voucher no longer sold; nothing was charged.
  voucher_retired: "This voucher isn't sold any more.",
  below_minimum: "This amount is below the card minimum.",
  place_cap: "This place can't take more credit for now. Try again later.",
  // MESITA-5760: the guest's voucher purchases reached the limit. The
  // screens say when it opens again from retry_at (MESITA-5896); this is
  // the line with no time.
  daily_limit: "You've reached the purchase limit for now. Try again later.",
  in_progress: "Your purchase is already on its way.",
  // A saved card (MESITA-3552; required since MESITA-4065)
  card_required: "Add a card to buy credit.",
  card_not_found: "That card was removed. Choose another card.",
  card_declined: "Your card was declined. Nothing was charged. Try another card.",
  card_needs_auth: "This card needs a bank check we can't show. Try another card.",
  card_failed: "Couldn't charge the card. Nothing was charged. Try again.",
  stripe_unreachable: "We couldn't reach the bank. Try again.",
  // Retries after an unknown outcome ran out (MESITA-4065).
  unconfirmed: "We couldn't confirm the payment. Check Wallet before trying again.",
  // MESITA-4647: the basket changed while the last payment is unconfirmed.
  unconfirmedChanged: "We're still checking your last payment. Pay the same vouchers again, or check Wallet.",
  failed: "Couldn't complete the purchase. Try again.",
  closed: "That purchase was cancelled. Tap Pay to start over.",
  // MESITA-5848: a tap answered by the guest's earlier purchase of the same
  // vouchers, which went through meanwhile. Said beside its receipt.
  earlier_paid: "Your earlier purchase went through. Nothing new was charged.",
  // MESITA-4384: express pay's kill switch, flipped while the sheet was open.
  disabled: "Apple Pay and Google Pay are off right now. Pay with a card.",
  payments_unavailable: "Payments aren't available right now. Try again later.",
};

/** What a refused buy does (MESITA-3549; MESITA-4065). card_required opens
 *  the card sheet; card_not_found lists the cards again and asks for another;
 *  place_cap opens the Offers shop's "Full for now" window; anything else
 *  says its line and reloads the offer. Never computes money. */
export type BuyRefusalAction =
  | { kind: "add_card"; line: string }
  | { kind: "reload_cards"; line: string }
  | { kind: "full"; line: string }
  | { kind: "say"; line: string; reload: boolean };

export function buyRefusalAction(code: string | null): BuyRefusalAction {
  if (code === "card_required") return { kind: "add_card", line: BUY_REFUSAL.card_required };
  if (code === "card_not_found") return { kind: "reload_cards", line: BUY_REFUSAL.card_not_found };
  if (code === "place_cap") return { kind: "full", line: BUY_REFUSAL.place_cap };
  const line = (code && BUY_REFUSAL[code]) || BUY_REFUSAL.failed;
  return { kind: "say", line, reload: true };
}

/** Whether a refusal frees the request_id (MESITA-5848): only when the
 *  server says the purchase under it is closed, so the next tap starts a new
 *  one. That is `closed` (a replay of a purchase that failed or expired),
 *  `card_declined` and `card_needs_auth` (the server cancelled the charge and
 *  released the rows), and card_failed on a request's first try (it ends the
 *  purchase before any confirm, MESITA-4919). Every other answer keeps the
 *  id: a 4xx such as card_not_found, or a 404 for a place no longer active,
 *  can answer the replay of a purchase still under review, and a new id
 *  could start a second one. No answer, a 5xx, stripe_unreachable or
 *  in_progress may have charged, so the retry carries the same id too. */
export function isDefinitiveRefusal(_status: number | null, code: string | null, firstTry = false): boolean {
  if (code === "card_failed") return firstTry;
  return code === "closed" || code === "card_declined" || code === "card_needs_auth";
}

/** Whether the server answered at all (MESITA-5848): a 4xx is its answer,
 *  even when it keeps the request_id. in_progress is not: the same request
 *  may still be charging, so it counts as an unknown outcome. */
export function isServerAnswer(status: number | null, code: string | null): boolean {
  return status !== null && status >= 400 && status < 500 && code !== "in_progress";
}

/** "MX$500" / "US$25.50": the one money format (moneyLabel, MESITA-5559).
 *  One formatter with the staff's proof page (web-visit), so both screens
 *  print the same peso. */
export const money = moneyLabel;

// ── Paying from credit (MESITA-3304, W2a) ───────────────────────────────────

/** A payment as the Pay tab shows it: the proof once paid. MESITA-4708: a
 *  bill has no card part, so no Checkout to resume. */
export type PayProof = {
  payment_id: string;
  place_name: string | null;
  /** The place's Premier tier and Mesita Payments mark beside its name
   *  (MESITA-3539), when known. */
  place_marks?: { tier: number | null; mesita_pay: boolean } | null;
  /** The row's state: open (a bill paid outside, waiting for the waiter),
   *  paid, refunded, partly_refunded, expired, failed, needs_review. */
  status: string;
  amount_cents: number;
  /** The parts (MESITA-3305); card_cents is 0 since MESITA-4708. */
  credit_cents?: number;
  card_cents?: number;
  tip_cents?: number;
  /** How much was refunded, when the server sends it: a partial refund
   *  reads "Refunded MX$N" (else "Partly refunded"). */
  refunded_cents?: number;
  /** The ticket number the guest typed, when the server sends it. */
  ticket?: string | null;
  currency: string;
  /** Null while the payment is still open. */
  paid_at: string | null;
  /** When staff marked the proof seen on service.mesita.ai. */
  proof_seen_at: string | null;
  proof: { token: string; url: string } | null;
  expires_at?: string | null;
  test_mode: boolean;
};

/** One of the guest's payments: its proof again and whether staff saw it. */
export async function apiGetPayment(client: SupabaseClient, paymentId: string): Promise<PayProof> {
  const r = await invokeEF<
    Omit<PayProof, "place_name" | "place_marks"> & {
      place: { id: string; name: string | null; marks?: { tier: number | null; mesita_pay: boolean } };
    }
  >(
    client,
    "consumer-payment-get",
    { payment_id: paymentId },
  );
  return {
    payment_id: r.payment_id,
    place_name: r.place?.name ?? null,
    place_marks: r.place?.marks ?? null,
    status: r.status,
    amount_cents: r.amount_cents,
    credit_cents: r.credit_cents,
    card_cents: r.card_cents,
    tip_cents: r.tip_cents,
    refunded_cents: r.refunded_cents,
    ticket: r.ticket ?? null,
    currency: r.currency,
    paid_at: r.paid_at,
    proof_seen_at: r.proof_seen_at,
    proof: r.proof,
    expires_at: r.expires_at,
    test_mode: r.test_mode,
  };
}

// ── The Pay tab's list (MESITA-3457) ────────────────────────────────────────

/** One place the guest can pay at now: their credit there, whether a bill
 *  can be paid outside, its offers, and the last 12 hours' payment. Every
 *  number is the server's. */
export type PayPlace = {
  place_id: string;
  name: string | null;
  /** The profile picture, the Wallet cards' round photo (MESITA-3536). */
  photo: string | null;
  /** The street address as the place reads it. */
  address: string | null;
  marks: { tier: number | null; mesita_pay: boolean };
  /** Null without a location, or for a place with no coordinates. */
  distance_m: number | null;
  currency: string;
  /** Spendable now: Available minus credit held by open payments. */
  available_cents: number;
  pending_cents: number;
  test_mode: boolean;
  paid_recent: { payment_id: string; total_cents: number; paid_at: string } | null;
  /** Cash Payments is on here (the owner's switch). */
  outside_ok?: boolean;
  /** MESITA-5732: Pay Bill is on here (active, the owner's switch on, not
   *  switched off by Mesita), the same rule a bill opens by. Absent from an
   *  older server: `outside_ok` decides (`checkoutOn`). */
  checkout_ok?: boolean;
  /** MESITA-4698: Loyalty Cards is On, so the place has offers (Get Discounts). */
  offers_ok?: boolean;
  /** Loyalty Cards is on at an active place: it takes Mesita credit. Absent
   *  from an older server reads as no. */
  credits_ok?: boolean;
  /** MESITA-5134: the server's one Prepay flag (offers on, Stripe charging,
   *  not paused); false shows no bonus. Absent from an older server: `sell`
   *  decides. */
  vouchers_on_sale?: boolean;
  /** What the guest can buy here now (MESITA-4519), the card's offer
   *  slides, plus the Pay (cashback) offer the server already sends
   *  (MESITA-4731). Absent from an older server reads as none. */
  offers?: {
    sell: string[];
    /** MESITA-5158: Admin › Offers' preview order. */
    preview_order?: string[] | null;
    cashback_pct?: number | null;
    cashback_flat?: boolean;
    /** MESITA-4748/4766: the Back lines apart, for the Pay Bill sheet's
     *  boxes; null = that line is Off. Absent from an older server reads as
     *  no boxes. `cashback_pct` is the higher of the two. */
    welcome_pct?: number | null;
    returning_pct?: number | null;
    /** MESITA-4764: each voucher's bonus here in whole percent. */
    voucher_pct?: Record<string, number>;
  };
  /** MESITA-4770: the line this guest's next bill here falls in. */
  visit_line?: "welcome" | "returning";
};

/** NO CHECKOUT, NO PAY (Pato, 2026-12-04, MESITA-5782): the Pay Bill list
 *  draws Pay only where the server's `checkout_ok` says Pay Bill is on. An
 *  older server without it: `outside_ok`, and a place missing both counts
 *  as payable, as before (MESITA-5327). */
export function checkoutOn(p: Pick<PayPlace, "checkout_ok" | "outside_ok">): boolean {
  return typeof p.checkout_ok === "boolean" ? p.checkout_ok : p.outside_ok !== false;
}

/** ONE PLACE'S FLAG (MESITA-5732's door, consumer-pay-place-name-get): a
 *  search hit is not in the loaded list, so the list asks before it draws
 *  Pay. True only when the server says so. */
export async function apiPayPlaceCheckout(client: SupabaseClient, placeId: string): Promise<boolean> {
  const r = await invokeEF<{ checkout_ok?: boolean }>(client, "consumer-pay-place-name-get", { place_id: placeId });
  return r.checkout_ok === true;
}

/** MESITA-4813: the Cashback this guest's next bill here earns, in basis
 *  points (0 = none). pay_bill_pay decides the same. */
export function payPlaceCashbackBps(p: PayPlace | null): number {
  return p?.offers && p.offers_ok ? visitBps(p) : 0;
}

function visitBps(p: PayPlace): number {
  const o = p.offers;
  if (!o) return 0;
  const line = p.visit_line;
  const pct = line === "returning" ? o.returning_pct : o.welcome_pct;
  return pct && pct > 0 ? Math.round(pct * 100) : 0;
}

/** A rate in basis points of a bill, rounded down. */
export function bpsOf(billCents: number, bps: number): number {
  return bps > 0 && billCents > 0 ? Math.floor((billCents * bps) / 10000) : 0;
}

/** Which of a place's Offers tabs have something on (MESITA-4731, D5;
 *  Post left with Stories, MESITA-4766). */
export function payPlaceTabs(p: PayPlace): { prepay: boolean; pay: boolean } {
  const o = p.offers;
  return {
    prepay: (o?.sell?.length ?? 0) > 0,
    pay: (o?.cashback_pct ?? 0) > 0,
  };
}

/** The places, credit first then nearest. `at` is rounded by the caller and
 *  never stored by the server. A `bad_location` answer is retried once
 *  without it. */
export async function apiListPayPlaces(
  client: SupabaseClient,
  at: { lat: number; lng: number } | null,
): Promise<PayPlace[]> {
  return (await apiListPayPlacesBatched(client, at)).places;
}

/** Pay Bill's and Buy Credits' batch when the server names none (an older
 *  function): the Paypage lane's default (MESITA-5263). */
export const PAY_BATCH_DEFAULT = 20;

/** The places and the Paypage lane's Batch size (Admin › Discovery › Lanes,
 *  MESITA-5263): how many the list shows at once. */
export async function apiListPayPlacesBatched(
  client: SupabaseClient,
  at: { lat: number; lng: number } | null,
): Promise<{ places: PayPlace[]; batch: number }> {
  try {
    const r = await invokeEF<{ places: PayPlace[]; batch?: number }>(client, "consumer-pay-places-list", at ? { lat: at.lat, lng: at.lng } : {});
    const batch = typeof r.batch === "number" && Number.isFinite(r.batch) && r.batch >= 1 ? Math.floor(r.batch) : PAY_BATCH_DEFAULT;
    return { places: r.places ?? [], batch };
  } catch (e) {
    if (at && (e as { code?: string }).code === "bad_location") return await apiListPayPlacesBatched(client, null);
    throw e;
  }
}

/** The page that asked (MESITA-5312): Pay Bill reads lane `pay`, Buy
 *  Credits lane `credits`. */
export type PayDoor = "pay" | "credits";

/** ONE PAGE OF A DOOR'S LIST (MESITA-5312, Pato: "you are actually loading
 *  all the instances and that is wrong"): `batch` places from `offset`, in
 *  the door's order (the server's), and where the next page starts (null at
 *  the end). */
export async function apiListPayPlacesPage(
  client: SupabaseClient,
  at: { lat: number; lng: number } | null,
  door: PayDoor,
  offset: number,
): Promise<{ places: PayPlace[]; batch: number; nextOffset: number | null }> {
  try {
    const r = await invokeEF<{ places: PayPlace[]; batch?: number; next_offset?: number | null }>(
      client,
      "consumer-pay-places-list",
      at ? { lat: at.lat, lng: at.lng, door, offset } : { door, offset },
    );
    const batch = typeof r.batch === "number" && Number.isFinite(r.batch) && r.batch >= 1 ? Math.floor(r.batch) : PAY_BATCH_DEFAULT;
    const places = r.places ?? [];
    // An older function answers every place and no next_offset: one page then.
    const nextOffset = typeof r.next_offset === "number" && r.next_offset > offset ? r.next_offset : null;
    return { places, batch, nextOffset };
  } catch (e) {
    if (at && (e as { code?: string }).code === "bad_location") return await apiListPayPlacesPage(client, null, door, offset);
    throw e;
  }
}

/** One tap's request id. A retry of the same place and amount keeps it (the
 *  server replays it to the payment that went through); a new place or
 *  amount mints a fresh one, since the server reads a kept id with another
 *  amount as `taken`. The page drops it after any answer with a code. */
export type PayAttempt = { requestId: string; placeId: string; amountCents: number };

export function attemptFor(
  prev: PayAttempt | null,
  placeId: string,
  amountCents: number,
  mint: () => string = () => crypto.randomUUID(),
): PayAttempt {
  if (prev && prev.placeId === placeId && prev.amountCents === amountCents) return prev;
  return { requestId: mint(), placeId, amountCents };
}

/** "Nov 1, 2026". */
export function entryDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export const ENTRY_LABEL: Record<string, string> = {
  prepay: "Prepaid",
  // The paid part of a voucher; its bonus is its own "Bonus" row (MESITA-4257).
  // "Credits received" for an hour, then Pato: "Yes, say Voucher" (MESITA-4261).
  voucher: "Voucher",
  bonus: "Bonus",
  // MESITA-4698: earned on a paid bill, Pending 1 hour (MESITA-4717).
  // "Cashback" again (Pato, 2026-11-23, MESITA-4777: "back is too complex
  // to understand"; "Back" since MESITA-4725).
  cashback: "Cashback",
  // MESITA-4714's story reward; Stories left (MESITA-4766) but paid entries
  // stay in the guest's history under this name.
  story: "Instagram Story credit",
  spend: "Paid",
  reversal: "Refund",
  // Credit given back on a payment (MESITA-3750: it showed the raw word).
  refund: "Refund",
  // Sending credit to a friend (MESITA-3292)
  gift_out: "Sent to a friend",
  gift_in: "From a friend",
  gift_back: "Taken back",
};

/** An entry's label (MESITA-3750). A reversal reads from what it carries: a
 *  purchase_id is a refunded purchase; a payment_id is a refunded bill's
 *  credit taken back. The wallet_entries CHECK requires one of the two on
 *  every reversal, so the plain "Refund" fallback is defensive only. */
export function entryLabel(e: Pick<WalletEntry, "kind" | "purchase_id" | "payment_id" | "reason">): string {
  if (e.kind === "reversal") {
    if (e.purchase_id) return "Purchase refunded";
    if (e.payment_id) return "Credit taken back";
    return "Refund";
  }
  // A Back entry names its line (MESITA-4766): "Cashback · Welcome Visit".
  if (e.kind === "cashback" && e.reason && BACK_LINE_LABEL[e.reason]) return `${ENTRY_LABEL.cashback} · ${BACK_LINE_LABEL[e.reason]}`;
  return ENTRY_LABEL[e.kind] ?? e.kind;
}

/** The lines by a cashback entry's `reason` (MESITA-4766). ONE LINE SINCE
 *  MESITA-5124: every new entry's reason is "returning" and reads plain
 *  "Cashback", a first bill included; the one below names entries from
 *  before. */
export const BACK_LINE_LABEL: Record<string, string> = {
  welcome: "Welcome Visit",
};

// ── Sending credit to a friend (MESITA-3292) ────────────────────────────────

/** A link the guest sent that nobody took yet. */
/** One side of a gift (MESITA-4036): a first name and a photo (none when
 *  they have none); `you` is the guest reading it. */
export type GiftPerson = { name: string; photo: string | null; you: boolean };

/** A gift sent or received (MESITA-4036, the server's _shared/wallet/wallet-gifts.ts):
 *  open = nobody took it yet, claimed = a friend took it, taken_back = the
 *  sender took it back first. The recipient is null until someone takes it. */
export type GiftTicket = {
  gift_id: string;
  place_id: string;
  place: WalletBalance["place"];
  amount_cents: number;
  currency: string;
  status: "open" | "claimed" | "taken_back";
  role: "sender" | "recipient";
  created_at: string;
  claimed_at: string | null;
  taken_back_at: string | null;
  sender: GiftPerson;
  recipient: GiftPerson | null;
  /** `available_at`: when a received gift's credit turns Available
   *  (MESITA-4066); absent from a server before it. */
  entry: { kind: string; at: string; available_at?: string | null } | null;
  /** The gift's status from the ticket catalog (MESITA-5545): sent ·
   *  received · taken_back. Absent from an older answer. */
  ticket_status?: string | null;
};

export type SentLink = {
  gift_id: string;
  place_id: string;
  amount_cents: number;
  currency: string;
  created_at: string;
  /** Its link can be shown again (MESITA-4390); false for a link sent
   *  before, which can only be taken back. Absent from an older server. */
  can_share?: boolean;
};

/** The link a friend opens, short (MESITA-4390, Pato: "the link must only
 *  be mesita.ai/g/abcdef"): this app's host, no scheme, /g/<key>. /g/<key>
 *  forwards to the Wallet with the key, /wallet/gift/<key> (next.config). */
export function giftLink(token: string, host: string = typeof window === "undefined" ? "" : window.location.host): string {
  return `${host}${GIFT_SHORT_PREFIX}${encodeURIComponent(token)}`;
}

/** The short link's path prefix (MESITA-4390). */
export const GIFT_SHORT_PREFIX = "/g/";

/** An open gift's link again, for its sender (MESITA-4390). `token` is null
 *  for a link sent before links could be shown again: take it back. */
export async function apiGetGiftLink(
  client: SupabaseClient,
  giftId: string,
): Promise<{ gift_id: string; amount_cents: number; currency: string; token: string | null }> {
  return await invokeEF(client, "consumer-gift-link-get", { gift_id: giftId });
}

/** Sends credit at one place as a one-time link (a link only since
 *  MESITA-4223; MESITA-3737's 12-digit code is gone). `token` is null on a
 *  replay (the server keeps only its hash). Refusals arrive as EFError with a code from
 *  GIFT_REFUSAL. */
export async function apiSendCredit(
  client: SupabaseClient,
  args: { place_id: string; amount_cents: number; request_id: string },
): Promise<{
  outcome: "sent" | "already_sent";
  gift_id: string;
  amount_cents: number;
  currency: string;
  token: string | null;
}> {
  return await invokeEF(client, "consumer-gift-send", args);
}

export async function apiTakeBackCredit(client: SupabaseClient, giftId: string): Promise<{ amount_cents: number; currency: string }> {
  return await invokeEF(client, "consumer-gift-take-back", { gift_id: giftId });
}

/** What a credit link holds, read without taking it. */
export type GiftLook = {
  status: "open" | "claimed" | "taken_back";
  amount_cents: number;
  currency: string;
  /** The caller sent it. */
  mine: boolean;
  /** The caller already took it. */
  yours: boolean;
  place: WalletBalance["place"];
};

export async function apiLookGift(client: SupabaseClient, token: string): Promise<GiftLook> {
  const r = await invokeEF<{ gift: GiftLook }>(client, "consumer-gift-claim", { token, look: true });
  return r.gift;
}

export async function apiClaimGift(
  client: SupabaseClient,
  token: string,
): Promise<{ outcome: "claimed" | "already_claimed"; place_id: string; amount_cents: number; currency: string }> {
  return await invokeEF(client, "consumer-gift-claim", { token });
}

/** What the guest reads when sending or taking credit is refused. */
export const GIFT_REFUSAL: Record<string, string> = {
  sign_in: "Sign in first.",
  not_live: "Sending credit isn't open yet.",
  amount_required: "Type an amount to send.",
  above_cap: "That's more than one link can carry.",
  insufficient: "That's more than you can send here.",
  too_many_open: "You have 10 links waiting here. Take one back first.",
  taken: "That link was already sent.",
  gone: "That link isn't here.",
  claimed: "Someone already took this credit.",
  taken_back: "Your friend took this credit back.",
  own_gift: "This is your own link. Send it to a friend.",
  too_many_tries: "Too many wrong links. Try again in an hour.",
};
