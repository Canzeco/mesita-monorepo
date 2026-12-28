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

/** The Standard vouchers: the three a place switches on and off, each a
 *  column of its settings. */
export const STANDARD_VOUCHER_KEYS = [
  "voucher_200",
  "voucher_1000",
  "voucher_5000",
  // VIP IS DELETED (Pato, 2026-12-02, MESITA-5455): voucher_vip left the
  // catalog for good. WELCOME IS DELETED (Pato, 2026-12-19, MESITA-7490:
  // "complete remove and deprecate welcome voucher forever"): so did
  // voucher_welcome. It never sold one in production.
] as const;
export type StandardVoucherKey = (typeof STANDARD_VOUCHER_KEYS)[number];

/** The Special vouchers (MESITA-7718): credit a place sells out of a Menu
 *  Advance. `special_small` sells at Small's price and `special_big` at
 *  Big's; the place has no switch for them (an advance that is selling is the
 *  switch). */
export const SPECIAL_VOUCHER_KEYS = ["special_small", "special_big"] as const;
export type SpecialVoucherKey = (typeof SPECIAL_VOUCHER_KEYS)[number];

/** Every voucher key a purchase can hold. */
export const MONEY_VOUCHER_KEYS = [...STANDARD_VOUCHER_KEYS, ...SPECIAL_VOUCHER_KEYS] as const;
export type MoneyVoucherKey = (typeof MONEY_VOUCHER_KEYS)[number];

/** The Standard voucher whose price a Special voucher sells at. */
export const SPECIAL_PRICE_OF = {
  special_small: "voucher_200",
  special_big: "voucher_5000",
} as const satisfies Record<SpecialVoucherKey, StandardVoucherKey>;

/** The three kinds of voucher (MESITA-7718): Standard, Special, Bid. */
export type VoucherKind = "standard" | "special" | "bid";

/** THE ONE TEST for "which kind is this" (MESITA-7718; SQL's twin is
 *  internal.voucher_is_special). Nothing else compares key strings. A won
 *  bid's purchase holds the key `bid`; every other key that is not Special,
 *  a retired one included, is Standard. Pure. */
export function voucherKindOf(key: string | null | undefined): VoucherKind {
  if (key === "bid") return "bid";
  if (typeof key === "string" && (SPECIAL_VOUCHER_KEYS as readonly string[]).includes(key)) return "special";
  return "standard";
}

/** Whether a key is one of the Special vouchers, as a type guard. Pure. */
export function isSpecialVoucher(key: string | null | undefined): key is SpecialVoucherKey {
  return voucherKindOf(key) === "special";
}

/** Whether a key is one of the three Standard vouchers on the catalog, as a
 *  type guard. Pure. */
export function isStandardVoucher(key: string | null | undefined): key is StandardVoucherKey {
  return typeof key === "string" && (STANDARD_VOUCHER_KEYS as readonly string[]).includes(key);
}

/** MESITA-5134: the order a one-voucher preview picks in (the place card,
 *  the list rows): the first of these on sale is the one shown. */
export const PREVIEW_ORDER: readonly StandardVoucherKey[] = ["voucher_5000", "voucher_200", "voucher_1000"];

/** Catalog vouchers that are not sold. A key here stays in the catalog, but
 *  moneyState never lists it: not in `sell`, not in `unavailable`, never a
 *  preview. The buy door refuses it (vouchers.ts buyRefusal), whatever the
 *  owner's stored switch says.
 *  EMPTY: THREE VOUCHERS SELL (Pato, 2026-12-27, MESITA-8092: Small MX$200
 *  +5%, Medium MX$500 +10%, Big MX$2,000 +20%). Medium was here from
 *  MESITA-6667 until then. The set stays as the one place a voucher is taken
 *  off sale. */
export const OFF_SALE_VOUCHERS: ReadonlySet<MoneyVoucherKey> = new Set<MoneyVoucherKey>([]);

/** The voucher a preview shows: the first of PREVIEW_ORDER in `sell` (the
 *  vouchers on sale, the guest's own when known), or null when none is. */
export function previewVoucher(sell: readonly MoneyVoucherKey[]): StandardVoucherKey | null {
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
} & Record<StandardVoucherKey, boolean>;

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
  | "paused";

/** Vouchers in the catalog that are not on sale yet, and why; none today.
 *  Business › Payments and the guest's Offers page list none of them (both
 *  filter on this record), and the buy EF refuses them, whatever the owner's
 *  stored switch says. Deleting a line brings that voucher back. */
export const NOT_YET_SELLABLE: Partial<Record<MoneyVoucherKey, VoucherReason>> = {};

export type PayWay = "credit" | "card" | "both" | "none";

/** What the caller knows beyond the switches (MESITA-7718). `special` is
 *  the Special gate as the server read it: the flag `special_vouchers` AND
 *  money_config.collect_special_share. Absent or false, moneyState says
 *  nothing about Special and its answer is today's, key for key. */
export type MoneyGate = { special?: boolean };

/** Special vouchers as the switches and the account allow them
 *  (MESITA-7718). Whether one can be bought also needs a selling advance
 *  with room, which only the server knows (the offer's `left_count`). */
export type SpecialMoneyState = {
  sell: SpecialVoucherKey[];
  unavailable: Partial<Record<SpecialVoucherKey, VoucherReason>>;
};

export type MoneyState = {
  /** The Standard vouchers a guest can buy here now. Never a Special key:
   *  those are in `special`. */
  sell: StandardVoucherKey[];
  /** Every Standard voucher not in `sell`, with its reason
   *  (OFF_SALE_VOUCHERS are in neither). */
  unavailable: Partial<Record<StandardVoucherKey, VoucherReason>>;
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
  preview_voucher: StandardVoucherKey | null;
  /** MESITA-7718: present only when the caller passed the Special gate on.
   *  It never moves `sell`, the green mark, `vouchers_on_sale` or the
   *  preview. */
  special?: SpecialMoneyState;
};

export function moneyState(settings: MoneySettings, account: MoneyAccount, balance: MoneyBalance, gate?: MoneyGate): MoneyState {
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
  const sell: StandardVoucherKey[] = [];
  const unavailable: Partial<Record<StandardVoucherKey, VoucherReason>> = {};
  // MESITA-5134: each voucher is its own switch; Cashback (loyalty_cards)
  // no longer gates them.
  for (const key of STANDARD_VOUCHER_KEYS) {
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
  // MESITA-7718: Special has no owner switch per key. Mesita's own switch,
  // Accept Stripe Payments and Mesita Prepayments stop it as they stop every
  // sale; then the account must charge.
  let special: SpecialMoneyState | undefined;
  if (gate?.special === true) {
    special = { sell: [], unavailable: {} };
    for (const key of SPECIAL_VOUCHER_KEYS) {
      if (adminVouchersOff || !prepayments) special.unavailable[key] = "off";
      else if (!charges) special.unavailable[key] = "needs_account";
      else if (NOT_YET_SELLABLE[key]) special.unavailable[key] = NOT_YET_SELLABLE[key];
      else special.sell.push(key);
    }
  }
  return {
    sell,
    unavailable,
    cash,
    loyalty_cards: loyaltyCards,
    pay,
    mesita_pay,
    vouchers_on_sale: sell.length > 0,
    preview_voucher: previewVoucher(sell),
    ...(special ? { special } : {}),
  };
}
