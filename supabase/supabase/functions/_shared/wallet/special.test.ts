// MESITA-7718 (money): Special vouchers on the server, off.
//
// What is pinned here, each a way money or a payload could go wrong:
//   - Mesita's share of a sale and its rounding, and the worked example of
//     docs/vouchers/special.md, cent for cent;
//   - which switch a charge follows, in all four combinations of collect_fee
//     and collect_special_share;
//   - a Special purchase paid without the share on its charge owes it, and is
//     never measured against the balance limit;
//   - application_fee.refunded on a Special purchase: applied once per event
//     id, capped at what is owed, an unknown purchase acknowledged, a failed
//     write thrown;
//   - with the gate off, or without the client's marker, every payload is
//     what it was before Special existed;
//   - the kind helper, and every code wallet_open_purchase can answer;
//   - Admin's doors: special_off while the flag is off, and no bank reference
//     in any log line;
//   - the nightly report's four lists.
// The SQL half (the lock, the advance's room, the give-back) is pgTAP's.

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { AccountRow } from "../business/payments.ts";
import type { PaymentSettings } from "../business/payments-settings.ts";
import { purchaseRow } from "../business/payments-ledger.ts";
import { listSpecialAdvances, parseRecord, parseSettle, parseStatus, recordSpecialAdvance, settleSpecialShareReturn, setSpecialAdvanceStatus, withoutReferences } from "../admin/special-advances.ts";
import { applicationFeeRefunded } from "../premier/platform-fee-events.ts";
import type { PlatformDeps, PlatformEvent } from "../premier/platform-event-deps.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";
import { fakeAdmin, type FakeOp, type FakeResult } from "../testing/fake-admin.ts";
import { applySpecialFeeRefunded, collectSwitchFor, FEE_AT_CHARGE, NO_FEE_AT_CHARGE, purchaseFeeCents, specialShareCents, specialShareOwedCents, specialSplit, voucherFeeCents } from "./fee.ts";
import { MONEY_CODES } from "./money-codes.ts";
import { moneyConfigFrom } from "./money-config.ts";
import { isSpecialVoucher, isStandardVoucher, MONEY_VOUCHER_KEYS, moneyState, SPECIAL_PRICE_OF, SPECIAL_VOUCHER_KEYS, STANDARD_VOUCHER_KEYS, voucherKindOf } from "./money-state.ts";
import { SPECIAL_CONFIG_DEFAULT, specialConfigFrom, VOUCHER_CATALOG, voucherPriceCents } from "./money.ts";
import { noGiveBack, overFace, shareOwed, shareReturnOwedByPlace } from "./special-reconcile.ts";
import { specialGate, specialGateFrom, specialLeftFrom, specialShown, specialShownFrom, withoutSpecial } from "./special.ts";
import { paidToAnotherOwner, readFormerOwnerAdvance } from "./special-payee.ts";
import { parseBasket, specialAlone } from "./voucher-basket.ts";
import { threeDSecureFor } from "./voucher-card-gates.ts";
import { recheckLimitAtSettle } from "./voucher-limit.ts";
import { openPurchaseRow, openRefusal, specialBuyRefusal } from "./voucher-open.ts";
import { allLines, catalogLines, offerFrom, offerLines, specialLines } from "./vouchers.ts";
import { lineVoucher, uncreditedPurchases } from "./wallet-read.ts";

const PLACE = "00000000-0000-4000-8000-0000000a7718";
const GUEST = "00000000-0000-4000-8000-0000000b7718";
const REQUEST = "00000000-0000-4000-8000-0000000c7718";
const ROW = "00000000-0000-4000-8000-0000000d7718";
const ADVANCE = "00000000-0000-4000-8000-0000000e7718";
const ADMIN = "00000000-0000-4000-8000-0000000f7718";
const PAYEE = "acct_1TestPayee7767";

const ALL_ON: PaymentSettings = {
  stripe_payments: true, pay_cards: true, prepayments: true, loyalty_cards: true, cash_payments: true,
  voucher_200: true, voucher_1000: true, voucher_5000: true, bids: true,
};
const ACCOUNT: AccountRow = {
  place_id: PLACE, stripe_account_id: "acct_place", livemode: false, account_country: "MX", charges_enabled: true,
  details_submitted: true, payouts_enabled: true, requirements_due: [], disabled_reason: null,
};
const base = { settings: ALL_ON, account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null };
const LEFT = { special_small: 75, special_big: 7 };
const SPECIAL = { config: SPECIAL_CONFIG_DEFAULT, left: LEFT, former_owner: false };

/** Runs `fn` and returns every console line it wrote, joined. */
async function logged(fn: () => Promise<unknown>): Promise<string> {
  const out: string[] = [];
  const [log, error] = [console.log, console.error];
  console.log = (...a: unknown[]) => void out.push(a.map(String).join(" "));
  console.error = (...a: unknown[]) => void out.push(a.map(String).join(" "));
  try {
    await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
  return out.join("\n");
}

// ── The share ──────────────────────────────────────────────────────────────

Deno.test("Mesita's share is floor(price x (10000 - place_share_bps) / 10000): the price only, the odd cent stays with the place", () => {
  assertEquals(specialShareCents(200_00), 180_00);
  assertEquals(specialShareCents(2_000_00), 1_800_00);
  // Rounds down, never up: 9 of 9.9, 0 of 0.9.
  assertEquals(specialShareCents(11), 9);
  assertEquals(specialShareCents(1), 0);
  assertEquals(specialSplit(11), { share_cents: 9, place_cents: 2 });
  // Another configured share; out-of-range values clamp, never negative.
  assertEquals(specialShareCents(200_00, 2500), 150_00);
  assertEquals(specialShareCents(200_00, 0), 200_00);
  assertEquals(specialShareCents(200_00, 10000), 0);
  assertEquals(specialShareCents(200_00, 20000), 0);
  assertEquals(specialShareCents(200_00, -5), 200_00);
  assertEquals(specialShareCents(-100), 0);
  for (const price of [1, 7, 199, 200_00, 333_33, 2_000_00]) {
    for (const bps of [0, 1, 999, 1000, 3333, 10000]) {
      const s = specialSplit(price, bps);
      assertEquals(s.share_cents + s.place_cents, price, `${price} at ${bps}`);
      assert(Number.isInteger(s.share_cents) && s.share_cents >= 0 && s.place_cents >= 0);
    }
  }
});

Deno.test("the row's application_fee_cents: Mesita's share for a Special voucher, the 5% fee for any other", () => {
  assertEquals(purchaseFeeCents("special_small", "mxn", {}), 180_00);
  assertEquals(purchaseFeeCents("special_big", "mxn", {}), 1_800_00);
  assertEquals(purchaseFeeCents("special_small", "mxn", { special: { bonus_bps: 3333, place_share_bps: 2000 } }), 160_00);
  // The fee's own rate never touches a Special voucher, and the share never a Standard one.
  assertEquals(purchaseFeeCents("special_small", "mxn", { feeBps: 500 }), 180_00);
  assertEquals(purchaseFeeCents("voucher_200", "mxn", { feeBps: 500, special: { bonus_bps: 3333, place_share_bps: 0 } }), voucherFeeCents("voucher_200", "mxn", 500));
  assertEquals(purchaseFeeCents("voucher_200", "mxn", {}), 10_00);
});

Deno.test("a Special voucher sells at its Standard size's price, with special_config's bonus", () => {
  assertEquals(SPECIAL_PRICE_OF, { special_small: "voucher_200", special_big: "voucher_5000" });
  for (const k of SPECIAL_VOUCHER_KEYS) {
    for (const cur of ["mxn", "usd", "cad"]) assertEquals(voucherPriceCents(k, cur), voucherPriceCents(SPECIAL_PRICE_OF[k], cur), `${k} ${cur}`);
  }
  const lines = specialLines("mxn", { special: SPECIAL_CONFIG_DEFAULT });
  assertEquals([lines.special_small.price_cents, lines.special_small.bonus_cents, lines.special_small.credit_cents], [200_00, 66_66, 266_66]);
  assertEquals([lines.special_big.price_cents, lines.special_big.bonus_cents, lines.special_big.credit_cents], [2_000_00, 666_60, 2_666_60]);
  // The place's own cashback bonus never moves a Special voucher's.
  assertEquals(specialLines("mxn", { voucher_200: 5000, special: SPECIAL_CONFIG_DEFAULT }).special_small.bonus_cents, 66_66);
  assertEquals(specialConfigFrom(null), SPECIAL_CONFIG_DEFAULT);
  assertEquals(specialConfigFrom({ bonus_bps: 2500, place_share_bps: 1500 }), { bonus_bps: 2500, place_share_bps: 1500 });
  assertEquals(specialConfigFrom({ bonus_bps: -1, place_share_bps: 10001 }), SPECIAL_CONFIG_DEFAULT);
  assertEquals(specialConfigFrom({ bonus_bps: 33.5, place_share_bps: "1000" }), SPECIAL_CONFIG_DEFAULT);
});

Deno.test("the worked example: paid MX$10,000, face MX$20,000; 75 Smalls sell MX$19,999.50 of credit for MX$15,000; Mesita MX$13,500, the place MX$1,500", () => {
  const face = 20_000_00;
  const line = specialLines("mxn", { special: SPECIAL_CONFIG_DEFAULT }).special_small;
  const count = Math.floor(face / line.credit_cents);
  assertEquals(count, 75);
  assertEquals(count * line.credit_cents, 19_999_50);
  assertEquals(face - count * line.credit_cents, 50, "MX$0.50 of the face is never sold");
  assertEquals(count * line.price_cents, 15_000_00);
  const split = specialSplit(line.price_cents);
  assertEquals(count * split.share_cents, 13_500_00);
  assertEquals(count * split.place_cents, 1_500_00);
});

// ── The two switches ───────────────────────────────────────────────────────

Deno.test("collect_fee x collect_special_share: a Special charge follows the share switch alone, every other charge the fee switch alone", () => {
  const cases: Array<[boolean, boolean, boolean, boolean]> = [
    // collect_fee, collect_special_share → Special charge carries it, Standard charge carries it
    [false, false, false, false],
    [true, false, false, true],
    [false, true, true, false],
    [true, true, true, true],
  ];
  for (const [fee, share, special, standard] of cases) {
    const config = { collect_fee: fee, collect_special_share: share };
    for (const k of SPECIAL_VOUCHER_KEYS) assertEquals(collectSwitchFor(k, config), special, `${k} fee=${fee} share=${share}`);
    for (const k of [...STANDARD_VOUCHER_KEYS, "bid", null, undefined, "voucher_welcome"]) {
      assertEquals(collectSwitchFor(k, config), standard, `${k} fee=${fee} share=${share}`);
    }
  }
  // The switch is a stored boolean; absent or anything but true is off.
  assertEquals(moneyConfigFrom({}).collect_special_share, false);
  assertEquals(moneyConfigFrom({ collect_special_share: "true" }).collect_special_share, false);
  assertEquals(moneyConfigFrom({ collect_special_share: true }).collect_special_share, true);
  assertEquals(moneyConfigFrom({ collect_special_share: true }).collect_fee, false);
});

// ── Paid without the share ─────────────────────────────────────────────────

Deno.test("settle without the share: a Special purchase whose charge carried none owes its stored share; a marked one and any other kind owe nothing", () => {
  assertEquals(specialShareOwedCents({ voucher: "special_small", application_fee_cents: 180_00, fee_collected: NO_FEE_AT_CHARGE }), 180_00);
  assertEquals(specialShareOwedCents({ voucher: "special_small", application_fee_cents: 180_00, fee_collected: null }), 180_00);
  assertEquals(specialShareOwedCents({ voucher: "special_small", application_fee_cents: 180_00, fee_collected: FEE_AT_CHARGE }), 0);
  assertEquals(specialShareOwedCents({ voucher: "voucher_200", application_fee_cents: 10_00, fee_collected: NO_FEE_AT_CHARGE }), 0);
  assertEquals(specialShareOwedCents({ voucher: "bid", application_fee_cents: 10_00, fee_collected: null }), 0);
});

Deno.test("a Special purchase is never measured against the balance limit when it settles: one read, no limit read", async () => {
  const admin = fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      assertEquals(op.table, "wallet_purchases");
      return { data: { place_id: PLACE, currency: "mxn", livemode: false, voucher: "special_big" } };
    },
    rpc: (name) => {
      throw new Error(`unexpected rpc ${name}`);
    },
  });
  assertEquals(await recheckLimitAtSettle(admin.client, ROW), false);
  assertEquals(admin.ops.length, 1);
  assertEquals(admin.rpcs, []);
});

// ── application_fee.refunded ───────────────────────────────────────────────

/** special_fee_refunded_apply as SQL answers it: once per event id, capped at
 *  what the purchase is owed back. */
function feeWorld(opts: { voucher?: string; owed?: number; returned?: number; known?: boolean; rpcError?: string } = {}) {
  const row = { id: ROW, amount_cents: 200_00, application_fee_cents: 180_00, fee_collected: FEE_AT_CHARGE, currency: "mxn", voucher: opts.voucher ?? "special_small" };
  const state = { owed: opts.owed ?? 180_00, returned: opts.returned ?? 180_00, feeRefunded: 0 };
  const seen = new Set<string>();
  const admin = fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      if (op.table === "place_payment_accounts") return { data: { stripe_account_id: "acct_place" } };
      if (op.table === "wallet_purchases" && op.kind === "select") return { data: [row] };
      throw new Error(`unexpected ${op.kind} on ${op.table}`);
    },
    rpc: (name, args): FakeResult => {
      if (name === "wallet_fee_returned") {
        state.feeRefunded = Math.max(state.feeRefunded, Number(args.p_fee_returned));
        return { data: { ok: true } };
      }
      assertEquals(name, "special_fee_refunded_apply");
      if (opts.rpcError) return { error: { message: opts.rpcError } };
      if (opts.known === false) return { data: { ok: false, code: "not_found" } };
      const key = `${args.p_purchase_id}:${args.p_event_id}`;
      if (seen.has(key)) return { data: { ok: true, replay: true, applied_cents: 0, share_return_owed_cents: state.owed } };
      seen.add(key);
      const applied = Math.min(Number(args.p_fee_refunded_cents), state.owed);
      state.owed -= applied;
      return { data: { ok: true, replay: false, applied_cents: applied, share_return_owed_cents: state.owed } };
    },
  });
  const stripe: StripeCall = (_m, path) => {
    if (path === "charges/ch_7718") return Promise.resolve({ id: "ch_7718", payment_intent: "pi_7718", application_fee: "fee_7718" });
    if (path === "application_fees/fee_7718") return Promise.resolve({ id: "fee_7718", amount: 180_00, amount_refunded: state.returned, currency: "mxn" });
    return Promise.reject(new Error(`unexpected Stripe call ${path}`));
  };
  const deps = { admin: admin.client, payments: { stripe, livemode: false } } as unknown as PlatformDeps;
  const event = (id: string) => ({
    id, type: "application_fee.refunded", livemode: false,
    data: { object: { id: "fee_7718", account: "acct_place", charge: "ch_7718", amount: 180_00, amount_refunded: state.returned } },
  }) as unknown as PlatformEvent;
  const applies = () => admin.rpcs.filter((r) => r.name === "special_fee_refunded_apply");
  return { admin, deps, event, state, applies };
}

Deno.test("fee refunded on a Special purchase: applied once per event id, the same event again applies nothing", async () => {
  const f = feeWorld({ owed: 180_00, returned: 180_00 });
  const first = await applicationFeeRefunded(f.deps, f.event("evt_1"), "t");
  assertEquals(first.status, 200);
  assertEquals((first.body as Record<string, unknown>).special, [{ purchase_id: ROW, outcome: "applied", applied_cents: 180_00 }]);
  assertEquals(f.applies().map((r) => r.args), [{ p_purchase_id: ROW, p_event_id: "evt_1", p_fee_refunded_cents: 180_00 }]);
  assertEquals(f.state.owed, 0);

  const again = await applicationFeeRefunded(f.deps, f.event("evt_1"), "t");
  assertEquals(again.status, 200);
  assertEquals((again.body as Record<string, unknown>).special, [{ purchase_id: ROW, outcome: "replay", applied_cents: 0 }]);
  assertEquals(f.state.owed, 0, "the replay cleared nothing more");
  assertEquals(f.applies().length, 2, "the event id is what makes it once, so the call is made and SQL answers replay");
});

Deno.test("fee refunded on a Special purchase: capped at what the place is owed back, and at the row's own share", async () => {
  // Stripe returned all 180.00 of the share; the place was owed back 50.00.
  const capped = feeWorld({ owed: 50_00, returned: 180_00 });
  const res = await applicationFeeRefunded(capped.deps, capped.event("evt_2"), "t");
  assertEquals((res.body as Record<string, unknown>).special, [{ purchase_id: ROW, outcome: "applied", applied_cents: 50_00 }]);
  assertEquals(capped.state.owed, 0);
  // Stripe reports more than the row's share (never real): the row's part is its share, no more.
  const over = feeWorld({ owed: 500_00, returned: 999_00 });
  await applicationFeeRefunded(over.deps, over.event("evt_3"), "t");
  assertEquals(over.applies()[0].args.p_fee_refunded_cents, 180_00);
  // A part came back: that part is what is handed over.
  const part = feeWorld({ owed: 180_00, returned: 45_00 });
  await applicationFeeRefunded(part.deps, part.event("evt_4"), "t");
  assertEquals(part.applies()[0].args.p_fee_refunded_cents, 45_00);
  assertEquals(part.state.owed, 135_00);
});

Deno.test("fee refunded: an unknown purchase is a 200 and a log line; a failed write throws so Stripe delivers again; a Standard purchase makes no Special call", async () => {
  const unknown = feeWorld({ known: false });
  let answer: Awaited<ReturnType<typeof applicationFeeRefunded>> | null = null;
  const lines = await logged(async () => {
    answer = await applicationFeeRefunded(unknown.deps, unknown.event("evt_5"), "t");
  });
  assertEquals(answer!.status, 200);
  assertEquals((answer!.body as Record<string, unknown>).special, [{ purchase_id: ROW, outcome: "unknown_purchase", applied_cents: 0 }]);
  assert(lines.includes("special_fee_unknown_purchase"), lines);

  const broken = feeWorld({ rpcError: "deadlock detected" });
  await assertRejects(() => applicationFeeRefunded(broken.deps, broken.event("evt_6"), "t"), Error, "special_fee_refunded_apply: deadlock detected");
  await assertRejects(
    () => applySpecialFeeRefunded(fakeAdmin({ table: () => ({ data: null }), rpc: () => ({ data: { ok: false, code: "bad_amount" } }) }).client, { purchaseId: ROW, eventId: "e", feeRefundedCents: 1 }),
    Error,
    "special_fee_refunded_apply: bad_amount",
  );

  const standard = feeWorld({ voucher: "voucher_200" });
  const res = await applicationFeeRefunded(standard.deps, standard.event("evt_7"), "t");
  assertEquals(res.body, { ok: true, kind: "voucher_fee", purchase_id: ROW, outcome: "fee_returned", fee_returned_cents: 180_00 });
  assertEquals(standard.applies(), []);
});

// ── Gate off, marker absent: today's payloads ──────────────────────────────

Deno.test("the gate is the flag AND the share switch; a read shows Special only to a client that sends special: true", async () => {
  assertEquals([specialGateFrom(false, { collect_special_share: false }), specialGateFrom(true, { collect_special_share: false })], [false, false]);
  assertEquals([specialGateFrom(false, { collect_special_share: true }), specialGateFrom(true, { collect_special_share: true })], [false, true]);
  for (const marker of [undefined, null, false, "true", 1, {}]) assertEquals(specialShownFrom(marker, true), false, String(marker));
  assertEquals([specialShownFrom(true, true), specialShownFrom(true, false)], [true, false]);

  const world = (flag: unknown, share: unknown) =>
    fakeAdmin({
      table: (op: FakeOp): FakeResult => ({ data: op.columns === "feature_flags" ? { feature_flags: { special_vouchers: flag } } : { money_config: { collect_special_share: share } } }),
      rpc: () => ({ data: null }),
    });
  for (const [flag, share, on] of [[false, false, false], [true, false, false], [false, true, false], [true, true, true], ["true", true, false]] as const) {
    assertEquals(await specialGate(world(flag, share).client), on, `flag=${flag} share=${share}`);
  }
  // No marker: nothing is read at all. Switch off: the flag is never read.
  const quiet = world(true, true);
  assertEquals(await specialShown(quiet.client, undefined), false);
  assertEquals(quiet.ops, []);
  const off = world(true, false);
  assertEquals(await specialGate(off.client, { collect_special_share: false }), false);
  assertEquals(off.ops, []);
  // A failed flag read is off.
  const failed = fakeAdmin({ table: () => ({ error: { message: "down" } }), rpc: () => ({ data: null }) });
  await logged(async () => assertEquals(await specialGate(failed.client, { collect_special_share: true }), false));
});

Deno.test("the offer without the Special input is today's offer, byte for byte; with it, only `special` is added", () => {
  const today = offerFrom(base);
  assertEquals("special" in today, false);
  assertEquals(JSON.stringify(offerFrom({ ...base, special: null })), JSON.stringify(today));
  assertEquals(JSON.stringify(offerFrom({ ...base, special: undefined })), JSON.stringify(today));
  // The Standard catalog, the sell list and the stock name the three Standard keys only.
  assertEquals(Object.keys(today.catalog), [...STANDARD_VOUCHER_KEYS]);
  assertEquals(Object.keys(catalogLines("mxn")), [...STANDARD_VOUCHER_KEYS]);
  assertEquals(today.sell.filter(isSpecialVoucher), []);

  const shown = offerFrom({ ...base, special: SPECIAL });
  const { special, ...rest } = shown;
  assertEquals(JSON.stringify(rest), JSON.stringify(today), "nothing else moved");
  assertEquals(special!.offers.map((r) => [r.voucher, r.price_cents, r.credit_cents, r.left_count, r.on_sale, r.reason, r.max_qty]), [
    ["special_small", 200_00, 266_66, 75, true, null, 1],
    ["special_big", 2_000_00, 2_666_60, 7, true, null, 1],
  ]);
});

Deno.test("moneyState without the gate is today's state; the Special part follows Prepayments, the account and Mesita's switch", () => {
  const settings = { stripe_payments: true, pay_cards: true, prepayments: true, loyalty_cards: true, voucher_200: true, voucher_1000: true, voucher_5000: true };
  const today = moneyState(settings, { charges_enabled: true }, null);
  assertEquals("special" in today, false);
  assertEquals(JSON.stringify(moneyState(settings, { charges_enabled: true }, null, {})), JSON.stringify(today));
  assertEquals(JSON.stringify(moneyState(settings, { charges_enabled: true }, null, { special: false })), JSON.stringify(today));
  const { special, ...rest } = moneyState(settings, { charges_enabled: true }, null, { special: true });
  assertEquals(JSON.stringify(rest), JSON.stringify(today));
  assertEquals(special, { sell: ["special_small", "special_big"], unavailable: {} });
  assertEquals(moneyState({ ...settings, prepayments: false }, { charges_enabled: true }, null, { special: true }).special, { sell: [], unavailable: { special_small: "off", special_big: "off" } });
  assertEquals(moneyState(settings, { charges_enabled: false }, null, { special: true }).special, { sell: [], unavailable: { special_small: "needs_account", special_big: "needs_account" } });
  // The place's Standard switches do not switch Special off.
  assertEquals(moneyState({ ...settings, voucher_200: false, voucher_5000: false }, { charges_enabled: true }, null, { special: true }).special!.sell, ["special_small", "special_big"]);
});

Deno.test("a Special row: sold out at 0 left, paused by Mesita, unknown count still sells; the guest's own limit caps it", () => {
  const rows = (o: Parameters<typeof offerFrom>[0]) => Object.fromEntries(offerFrom(o).special!.offers.map((r) => [r.voucher, [r.on_sale, r.reason, r.left_count, r.max_qty]]));
  assertEquals(rows({ ...base, special: { ...SPECIAL, left: { special_small: 3, special_big: 0 } } }), { special_small: [true, null, 3, 1], special_big: [false, "sold_out", 0, 0] });
  assertEquals(rows({ ...base, paused: true, special: SPECIAL }), { special_small: [false, "paused", 75, 0], special_big: [false, "paused", 7, 0] });
  assertEquals(rows({ ...base, special: { ...SPECIAL, left: null } }), { special_small: [true, null, null, 1], special_big: [true, null, null, 1] });
  assertEquals(rows({ ...base, guest: { held_cents: 0, limit_cents: 300_00 }, special: SPECIAL }), { special_small: [true, null, 75, 1], special_big: [true, null, 7, 0] });
  assertEquals(specialLeftFrom({ special_small_left: 4.9, special_big_left: -2 }), { special_small: 4, special_big: 0 });
  assertEquals(specialLeftFrom(null), { special_small: 0, special_big: 0 });
});

// MESITA-7793. What a failure here would cost: a new owner opens their own
// place in the guest app, reads "75 left", multiplies by the voucher's credit
// and knows what Mesita advanced to the former owner, to within one voucher.
Deno.test("a guest's Special rows carry no count while an open advance was paid to another owner, and still say on sale or sold out", async () => {
  const OWNER = "00000000-0000-4000-8000-0000000e7793";
  const FORMER = "00000000-0000-4000-8000-0000000f7793";
  // The rule, the same one Business › Payments reads (payments-special.ts).
  assertEquals(paidToAnotherOwner({ status: "selling", payee_owner_id: OWNER }, OWNER), false);
  assertEquals(paidToAnotherOwner({ status: "selling", payee_owner_id: FORMER }, OWNER), true);
  assertEquals(paidToAnotherOwner({ status: "paused", payee_owner_id: FORMER }, OWNER), true);
  assertEquals(paidToAnotherOwner({ status: "closed", payee_owner_id: FORMER }, OWNER), false, "a closed advance sells nothing and hides nothing");
  assertEquals(paidToAnotherOwner({ status: "selling", payee_owner_id: OWNER }, null), true, "no owner: nobody's");
  assertEquals(paidToAnotherOwner({ status: "selling" }, OWNER), true, "no payee: nobody's");

  // The rows: no number, and everything that decides a sale as before.
  const rows = (o: Parameters<typeof offerFrom>[0]) => Object.fromEntries(offerFrom(o).special!.offers.map((r) => [r.voucher, [r.on_sale, r.reason, r.left_count, r.max_qty]]));
  const hidden = { ...SPECIAL, former_owner: true };
  assertEquals(rows({ ...base, special: hidden }), { special_small: [true, null, null, 1], special_big: [true, null, null, 1] });
  assertEquals(rows({ ...base, special: { ...hidden, left: { special_small: 3, special_big: 0 } } }), { special_small: [true, null, null, 1], special_big: [false, "sold_out", null, 0] });
  assertEquals(rows({ ...base, guest: { held_cents: 0, limit_cents: 300_00 }, special: hidden }), { special_small: [true, null, null, 1], special_big: [true, null, null, 0] });
  // Sold out is still refused at the door, with no count but 0.
  const offer = offerFrom({ ...base, special: { ...hidden, left: { special_small: 0, special_big: 5 } } });
  assertEquals(specialBuyRefusal(offer, "special_small", ACCOUNT)?.detail, { voucher: "special_small", left_count: 0 });
  assertEquals(specialBuyRefusal(offer, "special_big", ACCOUNT), null);
  assertEquals(offer.special!.offers.map((r) => r.left_count), [null, null]);

  // The read: the place's advances against its owner now. Anything unread hides.
  const read = (advances: FakeResult, owner: FakeResult) =>
    readFormerOwnerAdvance(fakeAdmin({ table: (op) => (op.table === "special_advances" ? advances : owner), rpc: () => ({ data: null }) }).client, PLACE, false);
  const own = { data: [{ status: "selling", payee_owner_id: OWNER }, { status: "closed", payee_owner_id: FORMER }] };
  assertEquals(await read(own, { data: { consumer_id: OWNER } }), false);
  assertEquals(await read({ data: [] }, { data: null }), false, "no advance: nothing to hide, whoever owns the place");
  assertEquals(await read({ data: [{ status: "sold_out", payee_owner_id: FORMER }] }, { data: { consumer_id: OWNER } }), true);
  assertEquals(await read(own, { data: null }), true, "a place with no owner");
  const logs = await logged(async () => {
    assertEquals(await read({ error: { message: "down" } }, { data: { consumer_id: OWNER } }), true);
    assertEquals(await read(own, { error: { message: "down" } }), true);
  });
  assert(logs.includes("former_owner_read"));
});

Deno.test("reads without the marker: Special rows leave lists, a held credit line keeps a key the client knows, a Business row says its kind only when Special", () => {
  const rows = [{ id: "a", voucher: "voucher_200" }, { id: "b", voucher: "special_small" }, { id: "c", voucher: "bid" }, { id: "d", voucher: null }];
  assertEquals(withoutSpecial(rows, false).map((r) => r.id), ["a", "c", "d"]);
  assertEquals(withoutSpecial(rows, true).map((r) => r.id), ["a", "b", "c", "d"]);
  // A list with no Special row is the same list either way.
  const plain = rows.filter((r) => r.id !== "b");
  assertEquals(withoutSpecial(plain, false), withoutSpecial(plain, true));

  assertEquals(lineVoucher("voucher_200", false), { voucher: "voucher_200" });
  assertEquals(lineVoucher("voucher_200", true), { voucher: "voucher_200" });
  assertEquals(lineVoucher(undefined, true), { voucher: null });
  assertEquals(lineVoucher("bid", false), { voucher: "bid" });
  assertEquals(lineVoucher("special_small", false), { voucher: "voucher_200" });
  assertEquals(lineVoucher("special_big", false), { voucher: "voucher_5000" });
  assertEquals(lineVoucher("special_big", true), { voucher: "special_big", voucher_kind: "special" });

  const now = Date.parse("2027-02-11T12:00:00Z");
  const open = (voucher: string) => ({ id: voucher, status: "open", dispute_status: null, paid_at: null, refunded_cents: 0, place_id: PLACE, voucher, amount_cents: 200_00, bonus_cents: 0, currency: "mxn", created_at: "2027-02-11T11:59:00Z" });
  const purchases = [open("voucher_200"), open("special_small")];
  assertEquals(uncreditedPurchases(withoutSpecial(purchases, false), now).map((p) => p.voucher), ["voucher_200"]);
  assertEquals(uncreditedPurchases(withoutSpecial(purchases, true), now).map((p) => p.voucher).sort(), ["special_small", "voucher_200"]);

  const raw = { id: ROW, amount_cents: 200_00, refunded_cents: 0, application_fee_cents: 180_00, fee_refunded_cents: 0, fee_collected: FEE_AT_CHARGE, stripe_fee_cents: 8_00, stripe_fee_currency: "mxn", stripe_fee_payer: "account", currency: "mxn", paid_at: "2027-02-11T11:00:00Z" };
  const standard = purchaseRow({ ...raw, voucher: "voucher_200", application_fee_cents: 10_00 });
  assertEquals("voucher_kind" in standard, false);
  const special = purchaseRow({ ...raw, voucher: "special_small" });
  assertEquals([special.kind, special.voucher, special.voucher_kind, special.mesita_fee_cents], ["voucher", "special_small", "special", 180_00]);
});

// ── The kind helper ────────────────────────────────────────────────────────

Deno.test("voucherKindOf: Standard, Special or Bid; anything else is Standard, as every key before Special was", () => {
  assertEquals(MONEY_VOUCHER_KEYS, [...STANDARD_VOUCHER_KEYS, ...SPECIAL_VOUCHER_KEYS]);
  assertEquals(STANDARD_VOUCHER_KEYS.map(voucherKindOf), ["standard", "standard", "standard"]);
  assertEquals(SPECIAL_VOUCHER_KEYS.map(voucherKindOf), ["special", "special"]);
  assertEquals(voucherKindOf("bid"), "bid");
  for (const k of [null, undefined, "", "voucher_welcome", "SPECIAL_SMALL", "special", "special_medium"]) assertEquals(voucherKindOf(k), "standard", String(k));
  assertEquals([isSpecialVoucher("special_big"), isSpecialVoucher("voucher_5000"), isSpecialVoucher(null)], [true, false, false]);
  assertEquals([isStandardVoucher("voucher_200"), isStandardVoucher("special_small"), isStandardVoucher("bid"), isStandardVoucher("voucher_welcome")], [true, false, false, false]);
  // Every key on the catalog has a line, and only the Big-priced ones ask for 3-D Secure.
  for (const k of MONEY_VOUCHER_KEYS) assert(VOUCHER_CATALOG[k].price_cents > 0, k);
  assertEquals(Object.keys(allLines("mxn")), [...MONEY_VOUCHER_KEYS]);
  assertEquals(threeDSecureFor(["special_big"]), { payment_method_options: { card: { request_three_d_secure: "any" } } });
  assertEquals(threeDSecureFor(["voucher_5000"]), threeDSecureFor(["special_big"]));
  assertEquals(threeDSecureFor(["special_small"]), {});
  assertEquals(threeDSecureFor(["voucher_200", null]), {});
});

// ── Every code, a status ───────────────────────────────────────────────────

Deno.test("the four new codes are money codes, and every code wallet_open_purchase answers maps to a refusal; an unknown one maps to none", () => {
  for (const code of ["special_off", "special_alone", "special_sold_out", "special_unavailable"]) assert((MONEY_CODES as readonly string[]).includes(code), code);
  const ctx = { currency: "mxn", voucher: "special_small" as const, lines: specialLines("mxn", { special: SPECIAL_CONFIG_DEFAULT }) };
  const map = (res: Record<string, unknown>) => {
    const r = openRefusal(res, ctx);
    return r ? [r.status, r.code, r.detail ?? null] : null;
  };
  assertEquals(map({ code: "special_off" }), [409, "special_off", null]);
  assertEquals(map({ code: "special_alone" }), [400, "special_alone", { field: "items" }]);
  assertEquals(map({ code: "special_unavailable" }), [409, "special_unavailable", null]);
  assertEquals(map({ code: "special_sold_out", left_count: 0 }), [409, "special_sold_out", { voucher: "special_small", left_count: 0 }]);
  assertEquals(map({ code: "special_sold_out", left_count: 2 }), [409, "special_sold_out", { voucher: "special_small", left_count: 2 }]);
  assertEquals(map({ code: "special_sold_out" }), [409, "special_sold_out", { voucher: "special_small", left_count: 0 }]);
  assertEquals(map({ code: "share_mismatch" }), [409, "price_changed", { lines: [{ voucher: "special_small", qty: 1, price_cents: 200_00, bonus_cents: 66_66, credit_cents: 266_66 }] }]);
  assertEquals(map({ code: "place_cap" }), [409, "place_cap", null]);
  assertEquals(map({ code: "guest_cap", held_cents: 5, limit_cents: 9 }), [409, "guest_cap", { held_cents: 5, limit_cents: 9, currency: "mxn" }]);
  assertEquals(map({ code: "something_new" }), null);
  assertEquals(map({}), null);
});

Deno.test("a Special voucher is bought alone: one unit, no other line (400 special_alone, field items)", () => {
  const line = (voucher: string, qty = 1) => ({ voucher, qty });
  const one = parseBasket({ items: [line("special_small")] });
  assertEquals(one.ok && one.items.map((i) => [i.voucher, i.qty]), [["special_small", 1]]);
  for (const items of [[line("special_small", 2)], [line("special_small"), line("voucher_200")], [line("special_small"), line("special_big")]]) {
    const res = parseBasket({ items });
    assertEquals([res.ok, !res.ok && res.code], [false, "special_alone"], JSON.stringify(items));
  }
  assertEquals(specialAlone([{ voucher: "voucher_200", qty: 5, expected: null }, { voucher: "voucher_5000", qty: 5, expected: null }]), true);
  // The legacy single-voucher body names a Special voucher too.
  const legacy = parseBasket({ voucher: "special_big" });
  assertEquals(legacy.ok && legacy.items.map((i) => [i.voucher, i.qty]), [["special_big", 1]]);
});

Deno.test("the buy door's own Special gates: no Special part is special_off; sold out carries the count; Mesita's pause and the account read as every voucher's", () => {
  const offer = (o: Partial<Parameters<typeof offerFrom>[0]>) => offerFrom({ ...base, special: SPECIAL, ...o });
  assertEquals(specialBuyRefusal(offer({}), "special_small", ACCOUNT), null);
  const off = specialBuyRefusal(offerFrom(base), "special_small", ACCOUNT);
  assertEquals([off?.status, off?.code], [409, "special_off"]);
  const sold = specialBuyRefusal(offer({ special: { ...SPECIAL, left: { special_small: 0, special_big: 1 } } }), "special_small", ACCOUNT);
  assertEquals([sold?.status, sold?.code, sold?.detail], [409, "special_sold_out", { voucher: "special_small", left_count: 0 }]);
  assertEquals(specialBuyRefusal(offer({ paused: true }), "special_big", ACCOUNT)?.code, "paused");
  assertEquals(specialBuyRefusal(offer({ account: null }), "special_big", null)?.code, "no_account");
  assertEquals(specialBuyRefusal(offer({ settings: { ...ALL_ON, prepayments: false } }), "special_big", ACCOUNT)?.code, "not_available");
  assertEquals(specialBuyRefusal(offer({ currency: "eur" }), "special_big", ACCOUNT)?.code, "currency_mismatch");
  // The lines the door compares the guest's expected price with.
  assertEquals(Object.keys(offerLines(offerFrom(base))), [...STANDARD_VOUCHER_KEYS]);
  assertEquals(Object.keys(offerLines(offer({}))), [...MONEY_VOUCHER_KEYS]);
});

/** wallet_open_purchase's world for one Special lead. */
function openWorld(answer: Record<string, unknown>, config: unknown = { bonus_bps: 3333, place_share_bps: 1000 }) {
  return fakeAdmin({
    table: (op: FakeOp): FakeResult => {
      // The stored prices (cashback_defaults) and special_config (app_config): nothing else.
      if (op.table === "cashback_defaults") return { data: null };
      assertEquals(op.table, "app_config");
      return { data: { special_config: config } };
    },
    rpc: (name): FakeResult => {
      assertEquals(name, "wallet_open_purchase");
      return { data: answer };
    },
  });
}
const OPEN = { consumerId: GUEST, place: { id: PLACE, name: "Casa", slug: "casa" }, account: ACCOUNT, currency: "mxn", requestId: REQUEST, livemode: false } as unknown as Parameters<typeof openPurchaseRow>[1];

Deno.test("a Special lead opens alone: its Standard size's price, special_config's bonus, Mesita's share as the fee, no balance limit sent", async () => {
  const admin = openWorld({ ok: true, purchase_id: ROW });
  const res = await openPurchaseRow(admin.client, { ...OPEN, voucher: "special_small" });
  assertEquals(res, { ok: true, duplicate: false, purchaseId: ROW });
  assertEquals(admin.rpcs.length, 1);
  const args = admin.rpcs[0].args as { p_lead: Record<string, unknown>; p_followers: unknown[]; p_limit_cents: unknown };
  assertEquals([args.p_followers, args.p_limit_cents], [[], null]);
  assertEquals(
    [args.p_lead.voucher, args.p_lead.amount_cents, args.p_lead.bonus_cents, args.p_lead.application_fee_cents, args.p_lead.request_id, args.p_lead.place_id, args.p_lead.consumer_id],
    ["special_small", 200_00, 66_66, 180_00, REQUEST, PLACE, GUEST],
  );
  // No limit is read for it: the room is the advance's, inside SQL's lock.
  assertEquals(admin.ops.map((op) => op.table).sort(), ["app_config", "cashback_defaults"]);

  // Another configured share and bonus reach the row.
  const other = openWorld({ ok: true, purchase_id: ROW }, { bonus_bps: 2500, place_share_bps: 2000 });
  await openPurchaseRow(other.client, { ...OPEN, voucher: "special_big" });
  const lead = (other.rpcs[0].args as { p_lead: Record<string, unknown> }).p_lead;
  assertEquals([lead.amount_cents, lead.bonus_cents, lead.application_fee_cents], [2_000_00, 500_00, 1_600_00]);
});

Deno.test("a Special lead's refusals: sold out carries {voucher, left_count}; a follower is special_alone before any call; an unknown code throws", async () => {
  const sold = await openPurchaseRow(openWorld({ ok: false, code: "special_sold_out", left_count: 0 }).client, { ...OPEN, voucher: "special_small" });
  assertEquals(sold, { ok: false, status: 409, code: "special_sold_out", error: "That one just sold out here.", detail: { voucher: "special_small", left_count: 0 } });
  const unavailable = await openPurchaseRow(openWorld({ ok: false, code: "special_unavailable" }).client, { ...OPEN, voucher: "special_small" });
  assertEquals([(unavailable as { status: number }).status, (unavailable as { code: string }).code], [409, "special_unavailable"]);
  const off = await openPurchaseRow(openWorld({ ok: false, code: "special_off" }).client, { ...OPEN, voucher: "special_small" });
  assertEquals([(off as { status: number }).status, (off as { code: string }).code], [409, "special_off"]);

  for (const followers of [["voucher_200"], ["special_small"]] as const) {
    const admin = openWorld({ ok: true, purchase_id: ROW });
    const res = await openPurchaseRow(admin.client, { ...OPEN, voucher: "special_small", followers: [...followers] });
    assertEquals([(res as { status: number }).status, (res as { code: string }).code], [400, "special_alone"]);
    assertEquals([admin.ops, admin.rpcs], [[], []]);
  }
  // The price the guest saw is not today's: nothing opens.
  const moved = openWorld({ ok: true, purchase_id: ROW });
  const changed = await openPurchaseRow(moved.client, { ...OPEN, voucher: "special_small", seen: { special_small: { price_cents: 200_00, credit_cents: 220_00 } } });
  assertEquals([(changed as { code: string }).code, moved.rpcs], ["price_changed", []]);

  await assertRejects(() => openPurchaseRow(openWorld({ ok: false, code: "brand_new_code" }).client, { ...OPEN, voucher: "special_small" }), Error, "wallet_open_purchase: brand_new_code");
});

// ── Admin's doors ──────────────────────────────────────────────────────────

Deno.test("Admin's four doors answer 409 special_off while the flag is off, and call nothing", async () => {
  const admin = fakeAdmin({ table: () => ({ data: { feature_flags: { special_vouchers: false } } }), rpc: () => ({ data: { ok: true } }) });
  const doors = [
    () => listSpecialAdvances(admin.client, { place_id: PLACE }, ADMIN),
    () => recordSpecialAdvance(admin.client, { place_id: PLACE, paid_cents: 10_000_00, face_cents: 20_000_00, paid_reference: "SPEI 0001", payee_stripe_account_id: PAYEE }, ADMIN),
    () => setSpecialAdvanceStatus(admin.client, { advance_id: ADVANCE, action: "pause", reason: "asked" }, ADMIN),
    () => settleSpecialShareReturn(admin.client, { purchase_id: ROW, reference: "SPEI 0002", expected_cents: 90_00 }, ADMIN),
  ];
  for (const door of doors) {
    const res = await door();
    assertEquals(res.status, 409);
    assertEquals((await res.json()).code, "special_off");
  }
  assertEquals(admin.rpcs, []);
});

Deno.test("Admin's doors with the flag on: the contract's function and arguments; the bank reference is in no log line", async () => {
  const admin = fakeAdmin({
    table: () => ({ data: { feature_flags: { special_vouchers: true } } }),
    rpc: (name, args): FakeResult => {
      if (name === "special_advance_record") return { data: { ok: true, advance_id: ADVANCE, paid_reference: args.p_paid_reference } };
      if (name === "special_advances_list") return { data: { ok: true, advances: [{ id: ADVANCE, paid_reference: "SPEI-SECRET-0001" }] } };
      if (name === "special_share_return_settle") return { data: { ok: false, code: "nothing_owed", share_return_reference: "SPEI-SECRET-0002" } };
      return { data: { ok: true, status: "paused" } };
    },
  });
  const answers: Array<[number, Record<string, unknown>]> = [];
  const lines = await logged(async () => {
    for (
      const res of [
        await recordSpecialAdvance(admin.client, { place_id: PLACE, paid_cents: 10_000_00, face_cents: 20_000_00, paid_reference: " SPEI-SECRET-0001 ", payee_stripe_account_id: PAYEE }, ADMIN),
        await listSpecialAdvances(admin.client, { place_id: PLACE }, ADMIN),
        await setSpecialAdvanceStatus(admin.client, { advance_id: ADVANCE, action: "pause", reason: "asked" }, ADMIN),
        await settleSpecialShareReturn(admin.client, { purchase_id: ROW, reference: "SPEI-SECRET-0002", expected_cents: 90_00 }, ADMIN),
      ]
    ) answers.push([res.status, await res.json()]);
  });
  assertEquals(admin.rpcs.map((r) => r.name), ["special_advance_record", "special_advances_list", "special_advance_set_status", "special_share_return_settle"]);
  assertEquals(admin.rpcs[0].args, { p_place_id: PLACE, p_livemode: false, p_paid_cents: 10_000_00, p_face_cents: 20_000_00, p_paid_reference: "SPEI-SECRET-0001", p_admin: ADMIN, p_payee_stripe_account_id: PAYEE });
  assertEquals(admin.rpcs[1].args, { p_place_id: PLACE, p_livemode: false });
  assertEquals(answers[3][0], 409);
  assertEquals(admin.rpcs[2].args, { p_advance_id: ADVANCE, p_action: "pause", p_reason: "asked", p_admin: ADMIN });
  assertEquals(admin.rpcs[3].args, { p_purchase_id: ROW, p_reference: "SPEI-SECRET-0002", p_admin: ADMIN, p_expected_cents: 90_00 });
  assertEquals(answers.map(([status]) => status), [200, 200, 200, 409]);
  assertEquals(answers[3][1].code, "nothing_owed");
  // Four doors, four log lines, and no reference in any of them.
  assertEquals(lines.split("\n").length, 4);
  assert(!lines.includes("SECRET"), lines);
  assert(lines.includes(ADMIN) && lines.includes(PLACE));
  assertEquals(withoutReferences({ a: 1, paid_reference: "x", reference: "y", share_return_reference: "z", p_paid_reference: "q", p_reference: "r" }), { a: 1 });
});

Deno.test("Admin's bodies: a bad field is named and nothing is called; the face is never below what was paid", () => {
  const good = { place_id: PLACE, paid_cents: 10_000_00, face_cents: 20_000_00, paid_reference: "SPEI 0001", payee_stripe_account_id: PAYEE };
  assertEquals(parseRecord(good), { ok: true, input: good });
  assertEquals(parseRecord({ ...good, face_cents: good.paid_cents }).ok, true);
  // No face: SQL makes it twice what was paid.
  assertEquals(parseRecord({ ...good, face_cents: undefined }), { ok: true, input: { ...good, face_cents: null } });
  const bad = (over: Record<string, unknown>) => {
    const r = parseRecord({ ...good, ...over });
    return r.ok ? null : r.field;
  };
  assertEquals(bad({ place_id: "nope" }), "place_id");
  for (const v of [0, -1, 1.5, "100", null, Number.MAX_SAFE_INTEGER + 2]) assertEquals(bad({ paid_cents: v }), "paid_cents", String(v));
  assertEquals(bad({ face_cents: good.paid_cents - 1 }), "face_cents");
  assertEquals(bad({ face_cents: 0 }), "face_cents");
  for (const v of ["", "   ", null, 7, "x".repeat(201)]) assertEquals(bad({ paid_reference: v }), "paid_reference", String(v));
  // MESITA-7767: no advance without saying who was paid, and only a Stripe account is a payee.
  for (const v of [undefined, null, "", "  ", 7, "mock_acct_1", "acct_", "acct_1 or 1", PLACE]) assertEquals(bad({ payee_stripe_account_id: v }), "payee_stripe_account_id", String(v));

  assertEquals(parseStatus({ advance_id: ADVANCE, action: "resume" }), { ok: true, input: { advance_id: ADVANCE, action: "resume", reason: null } });
  assertEquals(parseStatus({ advance_id: ADVANCE, action: "close", reason: " done " }), { ok: true, input: { advance_id: ADVANCE, action: "close", reason: "done" } });
  const field = (b: Record<string, unknown>) => {
    const r = parseStatus(b);
    return r.ok ? null : r.field;
  };
  assertEquals(field({ advance_id: "x", action: "pause", reason: "r" }), "advance_id");
  assertEquals(field({ advance_id: ADVANCE, action: "delete", reason: "r" }), "action");
  assertEquals(field({ advance_id: ADVANCE, action: "pause" }), null);
  assertEquals(field({ advance_id: ADVANCE, action: "close" }), "reason");
  assertEquals(field({ advance_id: ADVANCE, action: "close", reason: "  " }), "reason");
  assertEquals(field({ advance_id: ADVANCE, action: "resume", reason: 5 }), "reason");

  const settle = { purchase_id: ROW, reference: "SPEI 0002", expected_cents: 90_00 };
  assertEquals(parseSettle(settle), { ok: true, input: settle });
  // The amount the admin confirmed is required: without it SQL would settle whatever is owed.
  for (const v of [undefined, null, 0, -1, 1.5, "9000"]) assertEquals(parseSettle({ ...settle, expected_cents: v }), { ok: false, field: "expected_cents" }, String(v));
  assertEquals(parseSettle({ purchase_id: "x", reference: "r" }), { ok: false, field: "purchase_id" });
  assertEquals(parseSettle({ purchase_id: ROW, reference: "" }), { ok: false, field: "reference" });
});

// ── The nightly report ─────────────────────────────────────────────────────

Deno.test("the nightly report: no give-back on an open advance, sold past the face, each place's open total it is owed back, paid without the share", () => {
  const p = (over: Record<string, unknown>) => ({
    id: "p", place_id: PLACE, status: "paid", currency: "mxn", livemode: false, amount_cents: 200_00, bonus_cents: 66_66, given_back_cents: 0,
    special_advance_id: ADVANCE, share_owed_cents: null, share_return_owed_cents: null, share_return_settled_at: null, paid_at: null, ...over,
  });
  // Ended without its credit back: listed with what is missing. Given back whole, or on a closed advance: not listed.
  const ended = [
    p({ id: "none", status: "expired" }),
    p({ id: "part", status: "failed", given_back_cents: 100_00 }),
    p({ id: "whole", status: "expired", given_back_cents: 266_66 }),
    p({ id: "closed", status: "expired", special_advance_id: "closed-advance" }),
    p({ id: "unlinked", status: "failed", special_advance_id: null }),
  ];
  assertEquals(noGiveBack(ended, new Set([ADVANCE])).map((r) => [r.purchase_id, r.credit_cents, r.given_back_cents, r.missing_cents]), [["none", 266_66, 0, 266_66], ["part", 266_66, 100_00, 166_66]]);

  const advances = [
    { id: ADVANCE, place_id: PLACE, currency: "mxn", livemode: false, face_cents: 20_000_00, sold_cents: 20_266_16, status: "sold_out" },
    { id: "fine", place_id: PLACE, currency: "mxn", livemode: false, face_cents: 20_000_00, sold_cents: 20_000_00, status: "sold_out" },
  ];
  const paid = [
    { id: "early", special_advance_id: ADVANCE, paid_at: "2027-02-11T10:00:00Z" },
    { id: "late", special_advance_id: ADVANCE, paid_at: "2027-02-12T09:00:00Z" },
    { id: "other", special_advance_id: "fine", paid_at: "2027-02-13T09:00:00Z" },
  ];
  assertEquals(overFace(advances, paid), [{ advance_id: ADVANCE, place_id: PLACE, currency: "mxn", livemode: false, face_cents: 20_000_00, sold_cents: 20_266_16, over_cents: 266_16, last_paid_purchase_id: "late" }]);
  assertEquals(overFace([advances[1]], paid), []);

  const OTHER = "00000000-0000-4000-8000-000000007719";
  const owed = [
    p({ id: "a", share_return_owed_cents: 180_00 }),
    p({ id: "b", share_return_owed_cents: 90_00 }),
    p({ id: "settled", share_return_owed_cents: 0, share_return_settled_at: "2027-03-01T00:00:00Z" }),
    p({ id: "zero", share_return_owed_cents: 0 }),
    p({ id: "c", place_id: OTHER, share_return_owed_cents: 1_800_00 }),
    p({ id: "live", livemode: true, share_return_owed_cents: 5_00 }),
  ];
  assertEquals(shareReturnOwedByPlace(owed), [
    { place_id: OTHER, currency: "mxn", livemode: false, purchases: 1, owed_cents: 1_800_00 },
    { place_id: PLACE, currency: "mxn", livemode: false, purchases: 2, owed_cents: 270_00 },
    { place_id: PLACE, currency: "mxn", livemode: true, purchases: 1, owed_cents: 5_00 },
  ]);
  assertEquals(shareOwed([p({ id: "owes", share_owed_cents: 180_00 }), p({ id: "clear", share_owed_cents: 0 }), p({ id: "never" })]), [
    { purchase_id: "owes", place_id: PLACE, currency: "mxn", livemode: false, share_owed_cents: 180_00 },
  ]);
  // Nothing Special anywhere: four empty lists.
  assertEquals([noGiveBack([], new Set()), overFace([], []), shareReturnOwedByPlace([]), shareOwed([])], [[], [], [], []]);
});
