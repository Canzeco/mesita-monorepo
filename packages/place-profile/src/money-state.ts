// moneyState (MESITA-3302). ONE source, generated copies: this file,
// packages/place-profile/src/money-state.ts and the phone's
// apps/mobile/shared/src/generated/shared/money-state.ts are byte-identical;
// `deno task sync-shared` copies, money-twins.test.ts and `sync-shared:check` refuse
// drift. It imports nothing, so it compiles under Deno and under the
// package's TypeScript alike.
//
// MoneySettings are the owner's switches; MoneyState is what they mean for a
// guest now, given the account and the guest's balance. It gates selling,
// never settling: credit lands whenever Stripe says a session is paid,
// whatever the switches read by then.
//
// Credit is the place's debt (MESITA-3408): the owner's selling switches
// never stop a guest spending it. `pay` is credit or both whenever
// spendable > 0, except where Pay Bill is off: Mesita's `admin_pay_off` (MESITA-5557) or the owner's
// switch (`cash_payments` explicitly false, MESITA-5908) reads `none`, the
// bill-open gate's own rule (payBillOffBy), so no surface offers a Pay that
// no waiter can open.
//
// `mesita_pay` is the green mark (the key keeps its old name: renaming a key
// breaks readers; the products are Mesita Payments and Mesita Prepayments,
// MESITA-3597): on when a guest can buy a voucher here now (Mesita
// Prepayments):
//   mesita_pay = sell.length > 0
// MESITA-4708: card payment of the bill is gone (off since MESITA-4698, Pato
// 2026-11-22: "only vouchers are sold in advance with Mesita"), and with it
// CARD_BILL_PAY_LIVE: a bill is paid with credit and the rest outside (cash
// or the place's own terminal). Card, Apple Pay and Google Pay buy vouchers.
// Two blind spots on purpose, because the list rows cannot see them: the
// admin pause and the guest's own limits do not turn the mark off.

export const MONEY_VOUCHER_KEYS = [
  // WELCOME IS BACK (Pato, 2026-11-22, MESITA-4645: "RETURN THE WELCOME
  // BONUS. WELCOME AND THEN THE OTHER BONUSES."): once per guest per place.
  "voucher_welcome",
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
  // VIP IS DELETED (Pato, 2026-12-02, MESITA-5455): voucher_vip left the
  // catalog for good.
] as const;
export type MoneyVoucherKey = (typeof MONEY_VOUCHER_KEYS)[number];

/** MESITA-5134: the order a one-voucher preview picks in (the place card,
 *  the list rows): the first of these on sale is the one shown. */
export const PREVIEW_ORDER: readonly MoneyVoucherKey[] = ["voucher_5000", "voucher_200", "voucher_1000"];

/** WELCOME IS GONE FOR THE MVP (Pato, 2026-12-06, MESITA-6212: "Remove
 *  Welcome Discount from all the app for the MVP"). Its key stays in the
 *  catalog so old purchases read, but moneyState never lists it: not in
 *  `sell`, not in `unavailable`, never a preview. The buy door refuses it
 *  (vouchers.ts buyRefusal), whatever the owner's stored switch says.
 *  MEDIUM IS GONE FOR THE MVP TOO (Pato, 2026-12-11, MESITA-6667: "(Small:
 *  $200MX: 10% Bonus). (Big: $2000MX: 20% Bonus). JUST THAT."): two vouchers
 *  sell, Small and Big; voucher_1000 leaves the same way. */
export const OFF_SALE_VOUCHERS: ReadonlySet<MoneyVoucherKey> = new Set(["voucher_welcome", "voucher_1000"]);

/** The voucher a preview shows: the first of PREVIEW_ORDER in `sell` (the
 *  vouchers on sale, the guest's own when known), or null when none is. */
export function previewVoucher(sell: readonly MoneyVoucherKey[]): MoneyVoucherKey | null {
  return PREVIEW_ORDER.find((k) => sell.includes(k)) ?? null;
}

/** The owner's switches, the Place states of docs/places/place-states.md (MESITA-3589).
 *  `pay_cards` is Mesita Payments (MESITA-3396, the key is never renamed:
 *  renaming resets live config); absent reads ON, so a reader from before it
 *  keeps working. `loyalty_cards` is Loyalty Cards (On only while a signed
 *  Loyalty Cards Agreement exists, enforced in SQL). `cash_payments` is Cash
 *  Payments (the waiter confirms a bill paid outside). A click signs (MESITA-4485), so Cash Payments does not wait on it.
 *  `prepayments` is Mesita Prepayments (MESITA-3597): a voucher sells only
 *  when it AND the voucher's own switch are on; absent reads ON, so a reader
 *  from before it keeps working. The six voucher switches are Mesita
 *  Prepayments' sub-settings. */
export type MoneySettings = {
  /** MESITA-3946: Accept Stripe Payments; Off stops cards and vouchers. Absent reads ON. */
  stripe_payments?: boolean;
  pay_cards?: boolean;
  prepayments?: boolean;
  loyalty_cards?: boolean;
  cash_payments?: boolean;
  /** MESITA-5557: Mesita's own switches, above the owner's (the admin
   *  console writes them, never the owner). `admin_vouchers_off` stops every
   *  voucher sale here; `admin_pay_off` stops Pay Bill (no bill is opened,
   *  none is confirmed paid outside). Absent reads not set; clearing one
   *  returns the place to the owner's switches, which it never touches. */
  admin_vouchers_off?: boolean;
  admin_pay_off?: boolean;
} & Record<MoneyVoucherKey, boolean>;

/** The place's connected account as the ledger last saw it; null = none. */
export type MoneyAccount = { charges_enabled: boolean } | null;

/** The guest's balance at the place; null = no account or nothing there. */
export type MoneyBalance = { spendable_cents: number } | null;

/** Why a voucher is not for sale right now. */
export type VoucherReason =
  | "off"
  | "needs_account"
  /** Loyalty Cards is Off here (MESITA-3589): no new credits, so no voucher. */
  | "needs_loyalty_cards"
  | "not_yet"
  | "needs_card_payments"
  | "needs_instagram"
  /** Selling is paused for every place (the admin console's kill switch). */
  | "paused"
  /** Welcome: this guest already had theirs here, or has paid here before.
   *  With the Welcome rules (MESITA-5746) "paid here before" is any credit
   *  bought here or any bill paid here; a gift received never counts. */
  | "used"
  /** Welcome (MESITA-5746, Genesis C1): the guest's account lacks a verified
   *  phone, an Instagram handle or a profile photo; the offer's
   *  `welcome_missing` names which. */
  | "requirements_missing";

/** Vouchers in the catalog that are not on sale, and why. Business ›
 *  Payments and the guest's Offers page list neither (both filter on this
 *  record), and the buy EF refuses both, whatever the owner's stored switch
 *  says. STORY IS PARKED (Pato, 2026-11-13, MESITA-3831: "remove story and
 *  vip for the moment"; VIP came back the same night, MESITA-3833). THE
 *  MX$5,000 VOUCHER IS RETIRED (Pato, MESITA-3834: "Lets remove the medium
 *  shit just like this ... KEEP IT LIKE THIS": four vouchers, Welcome · Small
 *  · Big · VIP, Big being the MX$1,000 one). Nothing else is removed: the
 *  switches, the catalog lines and Story's gates stay, and vouchers already
 *  bought keep working. Deleting a line brings that voucher back. MEDIUM IS
 *  BACK (Pato, 2026-11-15, MESITA-4056). Since MESITA-4152 Medium is
 *  voucher_1000 (MX$1,000 +20%) and Big voucher_5000 (MX$5,000 +30%).
 *  VIP IS PARKED AND STORY IS BACK (Pato, 2026-11-16, MESITA-4197: "Should
 *  we really have VIP or only Story???" ... "hide VIP for the moment"): the
 *  one-time offers are Welcome and Story. */
//  THE VIP OFFER IS GONE (Pato, 2026-11-17, MESITA-4249: "THE VIP OFFER IS
//  GONE ACROSS ALL THE APP"): the special offers are Welcome and Story. Its
//  key left the catalog; place_payment_settings.voucher_vip is a dead column.
//  THE WELCOME VOUCHER IS GONE TOO (Pato, 2026-11-21, MESITA-4636: "i don't
//  want fucking fradus"). Its key left the catalog;
//  place_payment_settings.voucher_welcome is a dead column, false
//  everywhere. Welcome purchases already paid stay in the ledger.
//  WELCOME IS BACK (Pato, 2026-11-22, MESITA-4645: "RETURN THE WELCOME
//  BONUS"): its key is in the catalog again and the column is a live switch.
//  STORIES ARE GONE (Pato, 2026-11-22, MESITA-4641/4642: "REMOVE STORIES FROM
//  EVERYWHERE"): voucher_story left the catalog the same way; its purchases
//  stay readable (the voucher is stored as text) and a buy is refused with
//  voucher_retired (vouchers.ts RETIRED_VOUCHERS).
//  WELCOME AND VIP ARE CASHBACK LINES NOW (Pato, 2026-11-22, MESITA-4698):
//  vouchers are Small · Medium · Big only, the bonus by amount alone. The two
//  keys stay in the catalog so old purchases read; every list hides them and
//  the buy door refuses them (vouchers.ts RETIRED_VOUCHERS).
//  WELCOME IS A VOUCHER AGAIN (Pato, 2026-11-28, MESITA-5124: "the welcome
//  thing is the voucher, not the visit"): on sale where the place switches
//  it on, once per guest per place.
//  VIP IS DELETED (Pato, 2026-12-02, MESITA-5455): voucher_vip left the
//  catalog, so nothing is listed here now.
//  WELCOME'S COLUMN IS DROPPED (MESITA-6514, MESITA-6517, 2026-12-09):
//  place_settings.voucher_welcome is gone; settingsFromRow answers it false
//  with no column behind it, and the key stays an off-sale catalog value.
export const NOT_YET_SELLABLE: Partial<Record<MoneyVoucherKey, VoucherReason>> = {};

export type PayWay = "credit" | "card" | "both" | "none";

export type MoneyState = {
  /** The vouchers a guest can buy here now. */
  sell: MoneyVoucherKey[];
  /** Every voucher not in `sell`, with its reason (OFF_SALE_VOUCHERS are
   *  in neither). */
  unavailable: Partial<Record<MoneyVoucherKey, VoucherReason>>;
  /** A bill paid outside can be confirmed here by the waiter's Received
   *  (Cash Payments On and a place code). */
  cash: boolean;
  /** Cashback is On here (loyalty_cards, MESITA-5134: its own switch).
   *  Off never stops a guest spending credit they already hold. */
  loyalty_cards: boolean;
  /** How a guest can pay here: from credit, by card, both, or not at all. */
  pay: PayWay;
  /** The green mark: Mesita Payments or Mesita Prepayments here now (see the header). */
  mesita_pay: boolean;
  /** MESITA-5134: the ONE flag every Prepay surface reads (the place page,
   *  the list pill, the Pay tab, the Business banner): one of the four
   *  vouchers switched on and Stripe charging. Here it knows the switches and
   *  the account only; the place reads (vouchers.ts vouchersOnSale) also fold
   *  in the admin pause and the Credits Limit. `loyalty_cards` is Cashback's
   *  own switch and never decides whether Prepay shows. */
  vouchers_on_sale: boolean;
  /** MESITA-5134: the one voucher a preview shows (PREVIEW_ORDER), or null. */
  preview_voucher: MoneyVoucherKey | null;
};

export function moneyState(settings: MoneySettings, account: MoneyAccount, balance: MoneyBalance): MoneyState {
  const charges = account?.charges_enabled === true;
  // Mesita Payments (MESITA-3396) needs the account too. Absent means on.
  // Accept Stripe Payments (MESITA-3946) is over both card products.
  const stripe = settings.stripe_payments !== false;
  const cards = charges && stripe && settings.pay_cards !== false;
  const loyaltyCards = settings.loyalty_cards === true;
  // MESITA-5557: Mesita's switches sit above every owner switch below.
  const adminVouchersOff = settings.admin_vouchers_off === true;
  const adminPayOff = settings.admin_pay_off === true;
  const cash = !adminPayOff && settings.cash_payments === true;
  // Mesita Prepayments (MESITA-3597). Absent means on, as pay_cards.
  const prepayments = stripe && settings.prepayments !== false;
  const sell: MoneyVoucherKey[] = [];
  const unavailable: Partial<Record<MoneyVoucherKey, VoucherReason>> = {};
  // MESITA-5134: each voucher is its own switch; Cashback (loyalty_cards)
  // no longer gates them.
  for (const key of MONEY_VOUCHER_KEYS) {
    if (OFF_SALE_VOUCHERS.has(key)) continue;
    if (adminVouchersOff || settings[key] !== true || !prepayments) unavailable[key] = "off";
    else if (!charges) unavailable[key] = "needs_account";
    else if (NOT_YET_SELLABLE[key]) unavailable[key] = NOT_YET_SELLABLE[key];
    else sell.push(key);
  }
  const credit = (balance?.spendable_cents ?? 0) > 0;
  // Pay Bill switched off, by Mesita or by the owner (MESITA-5908: the
  // owner's switch is `cash_payments` explicitly false, as the bill-open gate
  // payBillOffBy reads it; absent reads on): no way to pay here, credit
  // included (the credit stays the place's debt; it is not spent while
  // Pay Bill is off, since no bill can be opened).
  const payBillOff = adminPayOff || settings.cash_payments === false;
  const pay: PayWay = payBillOff ? "none" : credit && cards ? "both" : credit ? "credit" : cards ? "card" : "none";
  const mesita_pay = sell.length > 0;
  return {
    sell,
    unavailable,
    cash,
    loyalty_cards: loyaltyCards,
    pay,
    mesita_pay,
    vouchers_on_sale: sell.length > 0,
    preview_voucher: previewVoucher(sell),
  };
}
