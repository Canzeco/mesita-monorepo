// MESITA-5603: Stripe's fee on a voucher charge is the number Stripe
// reported, stored once, and never an estimate (money; MVP test rule).
import { assertEquals } from "jsr:@std/assert@1";
import { cardOfCharge, paidWith } from "./paid-card.ts";
import { recordStripeFee, spreadFee, type StoredStripeFee, type StripeFeeStore, stripeFeeOfApplicationFees, stripeFeeOfBalanceTransaction } from "./stripe-fee.ts";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { STRIPE_FEE_LINE_OF_MESITA } from "./fee.ts";

// MX$1,000 on a Mexican account: 3.6% + MX$3, plus 16% IVA on the fee.
const BT = {
  currency: "mxn",
  fee: 9_524,
  fee_details: [
    { amount: 3_900, currency: "mxn", type: "stripe_fee" },
    { amount: 624, currency: "mxn", type: "tax" },
    { amount: 5_000, currency: "mxn", type: STRIPE_FEE_LINE_OF_MESITA },
  ],
};

Deno.test("Stripe's fee is its fee lines and their tax, without Mesita's application fee", () => {
  assertEquals(stripeFeeOfBalanceTransaction(BT), { cents: 4_524, currency: "mxn", payer: "account" });
});

Deno.test("no balance transaction, or one with no Stripe fee line, is no fee: nothing is guessed", () => {
  assertEquals(stripeFeeOfBalanceTransaction(null), null);
  assertEquals(stripeFeeOfBalanceTransaction("txn_1"), null);
  assertEquals(stripeFeeOfBalanceTransaction({ currency: "mxn", fee: 4_524 }), null);
  // Mesita is the fee payer: the charge carries only the application fee.
  assertEquals(stripeFeeOfBalanceTransaction({ currency: "mxn", fee_details: [{ amount: 5_000, currency: "mxn", type: STRIPE_FEE_LINE_OF_MESITA }] }), null);
  // A line in another currency than the transaction is not added up.
  assertEquals(stripeFeeOfBalanceTransaction({ currency: "mxn", fee_details: [{ amount: 100, currency: "usd", type: "stripe_fee" }] }), null);
});

Deno.test("a zero-decimal currency's fee is stored in hundredths, like every ledger amount", () => {
  assertEquals(stripeFeeOfBalanceTransaction({ currency: "jpy", fee_details: [{ amount: 36, currency: "jpy", type: "stripe_fee" }] }), { cents: 3_600, currency: "jpy", payer: "account" });
});

Deno.test("a basket's fee is spread by price and the parts add up to Stripe's number", () => {
  const rows = [{ id: "a", amount_cents: 100_000 }, { id: "b", amount_cents: 20_000 }, { id: "c", amount_cents: 10_000 }];
  for (const fee of [0, 1, 2, 4_524, 5_489, 99_999]) {
    const parts = spreadFee(rows, fee);
    assertEquals(parts.reduce((s, p) => s + p.cents, 0), fee);
    assertEquals(parts.map((p) => p.id), ["a", "b", "c"]);
    assertEquals(parts.every((p) => p.cents >= 0), true);
  }
  assertEquals(spreadFee([{ id: "a", amount_cents: 100_000 }], 4_524), [{ id: "a", cents: 4_524 }]);
});

/** A store that writes a row's fee once, as the guarded update does. */
function fakeStore(rows: Array<{ id: string; amount_cents: number }>) {
  const stored = new Map<string, StoredStripeFee>();
  let writes = 0;
  const store: StripeFeeStore = {
    rows: () => Promise.resolve(rows.map((r) => ({ ...r, stripe_fee_cents: stored.get(r.id)?.cents ?? null }))),
    write(id, fee) {
      writes += 1;
      if (!stored.has(id)) stored.set(id, fee);
      return Promise.resolve();
    },
  };
  return { store, stored, writes: () => writes };
}

function stripeWith(bt: unknown, calls: string[] = []): StripeCall {
  return (method, path, params, opts) => {
    calls.push(`${method} ${path} ${JSON.stringify(params)} ${opts?.stripeAccount}`);
    return Promise.resolve({ id: "pi_1", status: "succeeded", latest_charge: { id: "ch_1", balance_transaction: bt } });
  };
}

Deno.test("the fee is read from the charge's balance transaction on the place's account and stored", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  const calls: string[] = [];
  assertEquals(await recordStripeFee(f.store, stripeWith(BT, calls), { paymentIntent: "pi_1", account: "acct_1" }), "recorded");
  assertEquals(calls, ['GET payment_intents/pi_1 {"expand":["latest_charge.balance_transaction"]} acct_1']);
  assertEquals(f.stored.get("a"), { cents: 4_524, currency: "mxn", payer: "account" });
});

Deno.test("a stored fee is not read again", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  await recordStripeFee(f.store, stripeWith(BT), { paymentIntent: "pi_1", account: "acct_1" });
  const never: StripeCall = () => Promise.reject(new Error("no stripe call expected"));
  assertEquals(await recordStripeFee(f.store, never, { paymentIntent: "pi_1", account: "acct_1" }), "already");
  assertEquals(f.writes(), 1);
});

Deno.test("two settlers at once store one fee per row, and a basket's rows add up to it", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }, { id: "b", amount_cents: 20_000 }]);
  const stripe = stripeWith(BT);
  const outcomes = await Promise.all([
    recordStripeFee(f.store, stripe, { paymentIntent: "pi_1", account: "acct_1" }),
    recordStripeFee(f.store, stripe, { paymentIntent: "pi_1", account: "acct_1" }),
  ]);
  assertEquals(outcomes, ["recorded", "recorded"]);
  assertEquals(f.stored.size, 2);
  assertEquals(f.stored.get("a")!.cents + f.stored.get("b")!.cents, 4_524);
  assertEquals(f.stored.get("a")!.cents, 3_770);
});

Deno.test("Stripe with no fee to report yet stores nothing", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  assertEquals(await recordStripeFee(f.store, stripeWith(null), { paymentIntent: "pi_1", account: "acct_1" }), "unavailable");
  assertEquals(await recordStripeFee(f.store, stripeWith("txn_unexpanded"), { paymentIntent: "pi_1", account: "acct_1" }), "unavailable");
  assertEquals(f.stored.size, 0);
});

Deno.test("a Stripe or database failure is an answer, never a throw: the credit before it stands", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  const down: StripeCall = () => Promise.reject(new Error("stripe is down"));
  assertEquals(await recordStripeFee(f.store, down, { paymentIntent: "pi_1", account: "acct_1" }), "failed");
  const broken: StripeFeeStore = { rows: () => Promise.reject(new Error("db")), write: () => Promise.resolve() };
  assertEquals(await recordStripeFee(broken, stripeWith(BT), { paymentIntent: "pi_1", account: "acct_1" }), "failed");
  assertEquals(f.stored.size, 0);
});

// MESITA-5847: on an account where Mesita pays Stripe (fee.ts FEE_PAYER), the
// charge's balance transaction on the place's account carries only Mesita's
// application fee; Stripe's fee is on the platform's side.
const PLACE_SIDE_MESITA_PAYS = { currency: "mxn", fee: 5_000, fee_details: [{ amount: 5_000, currency: "mxn", type: STRIPE_FEE_LINE_OF_MESITA }] };
const PLATFORM_SIDE = {
  object: "list",
  data: [{
    id: "fee_1",
    charge: "ch_1",
    balance_transaction: {
      currency: "mxn",
      fee: 4_524,
      fee_details: [{ amount: 3_900, currency: "mxn", type: "stripe_fee" }, { amount: 624, currency: "mxn", type: "tax" }],
    },
  }],
};

/** Stripe answering the PaymentIntent on the place's account and the
 *  application fee list on Mesita's own. */
function stripeBothSides(placeBt: unknown, platform: unknown, calls: string[] = [], applicationFee: string | null = "fee_1"): StripeCall {
  return (method, path, params, opts) => {
    calls.push(`${method} ${path} ${JSON.stringify(params)} ${opts?.stripeAccount ?? "platform"} ${opts?.signal ? "signal" : "nosignal"}`);
    if (path === "application_fees") return Promise.resolve(platform as Record<string, unknown>);
    return Promise.resolve({ id: "pi_1", status: "succeeded", latest_charge: { id: "ch_1", application_fee: applicationFee, balance_transaction: placeBt } });
  };
}

Deno.test("the platform's side: Stripe's fee on Mesita's ApplicationFee is the fee, paid by Mesita", () => {
  assertEquals(stripeFeeOfApplicationFees(PLATFORM_SIDE, "ch_1"), { cents: 4_524, currency: "mxn", payer: "application" });
  assertEquals(stripeFeeOfApplicationFees(PLATFORM_SIDE, "ch_other"), null);
  assertEquals(stripeFeeOfApplicationFees({ data: [] }, "ch_1"), null);
  assertEquals(stripeFeeOfApplicationFees(null, "ch_1"), null);
  // An application fee whose transaction holds no Stripe fee line is no fee.
  assertEquals(stripeFeeOfApplicationFees({ data: [{ charge: "ch_1", balance_transaction: { currency: "mxn", fee: 0, fee_details: [] } }] }, "ch_1"), null);
  assertEquals(stripeFeeOfApplicationFees({ data: [{ charge: "ch_1", balance_transaction: "txn_unexpanded" }] }, "ch_1"), null);
});

Deno.test("Mesita pays Stripe: the fee is read from the platform's side and stored as 'application'", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  const calls: string[] = [];
  assertEquals(await recordStripeFee(f.store, stripeBothSides(PLACE_SIDE_MESITA_PAYS, PLATFORM_SIDE, calls), { paymentIntent: "pi_1", account: "acct_1" }), "recorded");
  assertEquals(calls, [
    'GET payment_intents/pi_1 {"expand":["latest_charge.balance_transaction"]} acct_1 signal',
    'GET application_fees {"charge":"ch_1","limit":1,"expand":["data.balance_transaction"]} platform signal',
  ]);
  assertEquals(f.stored.get("a"), { cents: 4_524, currency: "mxn", payer: "application" });
});

Deno.test("the place pays Stripe: the platform's side is never read", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  const calls: string[] = [];
  assertEquals(await recordStripeFee(f.store, stripeBothSides(BT, PLATFORM_SIDE, calls), { paymentIntent: "pi_1", account: "acct_1" }), "recorded");
  assertEquals(calls.length, 1);
  assertEquals(f.stored.get("a")!.payer, "account");
});

Deno.test("Mesita pays Stripe but neither side reports a fee yet, or the charge carried no application fee: nothing is stored", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  assertEquals(await recordStripeFee(f.store, stripeBothSides(PLACE_SIDE_MESITA_PAYS, { data: [] }), { paymentIntent: "pi_1", account: "acct_1" }), "unavailable");
  const calls: string[] = [];
  assertEquals(await recordStripeFee(f.store, stripeBothSides(PLACE_SIDE_MESITA_PAYS, PLATFORM_SIDE, calls, null), { paymentIntent: "pi_1", account: "acct_1" }), "unavailable");
  assertEquals(calls.length, 1);
  assertEquals(f.stored.size, 0);
});

Deno.test("two settlers at once on a Mesita-pays basket store one fee per row that adds up to Stripe's", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }, { id: "b", amount_cents: 20_000 }]);
  const stripe = stripeBothSides(PLACE_SIDE_MESITA_PAYS, PLATFORM_SIDE);
  const outcomes = await Promise.all([
    recordStripeFee(f.store, stripe, { paymentIntent: "pi_1", account: "acct_1" }),
    recordStripeFee(f.store, stripe, { paymentIntent: "pi_1", account: "acct_1" }),
  ]);
  assertEquals(outcomes, ["recorded", "recorded"]);
  assertEquals(f.stored.get("a")!.cents + f.stored.get("b")!.cents, 4_524);
  assertEquals([f.stored.get("a")!.payer, f.stored.get("b")!.payer], ["application", "application"]);
});

Deno.test("a platform-side read that fails is an answer, never a throw", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100_000 }]);
  const stripe: StripeCall = (_m, path) =>
    path === "application_fees"
      ? Promise.reject(new Error("aborted"))
      : Promise.resolve({ id: "pi_1", latest_charge: { id: "ch_1", application_fee: "fee_1", balance_transaction: PLACE_SIDE_MESITA_PAYS } });
  assertEquals(await recordStripeFee(f.store, stripe, { paymentIntent: "pi_1", account: "acct_1" }), "failed");
  assertEquals(f.stored.size, 0);
});

// ── The card that paid (MESITA-6798) ───────────────────────────────────────

/** A charge paid with `card`, its fee as `bt` reports it. */
const chargedWith = (card: unknown, bt: unknown): StripeCall => () =>
  Promise.resolve({ id: "pi_1", latest_charge: { id: "ch_1", balance_transaction: bt, payment_method_details: { card } } });

Deno.test("the charged card is stored on every row, even while Stripe has no fee to report", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100 }, { id: "b", amount_cents: 100 }]);
  const cards: unknown[] = [];
  const store: StripeFeeStore = { ...f.store, writeCard: (id, card) => Promise.resolve(void cards.push([id, card])) };
  const visa = { brand: "visa", last4: "4242", exp_year: 2031, fingerprint: "x" };
  assertEquals(await recordStripeFee(store, chargedWith(visa, null), { paymentIntent: "pi_1", account: "acct_1" }), "unavailable");
  assertEquals(cards, [["a", { brand: "visa", last4: "4242" }], ["b", { brand: "visa", last4: "4242" }]]);
});

Deno.test("a card that cannot be stored never loses the fee, and no card stores none", async () => {
  const f = fakeStore([{ id: "a", amount_cents: 100 }]);
  const store: StripeFeeStore = { ...f.store, writeCard: () => Promise.reject(new Error("db")) };
  assertEquals(await recordStripeFee(store, chargedWith({ brand: "visa", last4: "4242" }, BT), { paymentIntent: "pi_1", account: "acct_1" }), "recorded");
  assertEquals(f.stored.get("a")!.cents, 4_524);
  assertEquals(cardOfCharge({ payment_method_details: { type: "link" } }), null);
  assertEquals(cardOfCharge({ payment_method_details: { card: { brand: "visa", last4: "42" } } }), null);
});

Deno.test("a ticket is told the card, the phone wallet, or nothing", () => {
  assertEquals(paidWith({ card_brand: "visa", card_last4: "4242", pay_with: null }), { brand: "visa", last4: "4242", wallet: null });
  assertEquals(paidWith({ pay_with: "apple_pay" }), { brand: null, last4: null, wallet: "apple_pay" });
  assertEquals(paidWith({ pay_with: "express" }), null);
});
