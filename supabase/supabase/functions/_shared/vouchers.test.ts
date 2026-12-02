// MESITA-3303 — the money rules of selling a voucher: who can buy what, why
// not, and the `opening` row a buy writes (the Checkout went with MESITA-4065;
// the saved-card charge is voucher-card.test.ts).

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MIN_CHARGE_CENTS, VOUCHER_CATALOG, voucherFeeCents } from "./money.ts";
import type { AccountRow, PaymentSettings } from "./payments.ts";
import { PREVIEW_ORDER, previewVoucher } from "./money-state.ts";
import { basketUnits, buyRefusal, guestReason, VIP_CHECK_MAX_AGE_MS, vipRefusal, CATALOG_LINES, guestBlocksFrom, guestSell, offerFrom, openPurchaseRow, overCreditLimit, parseBasket, priceChanged, settledOverLimit, sameUnits, voucherMetadata, catalogLines, vouchersLeft, offerStock, BASKET_MAX_QTY } from "./vouchers.ts";

const PLACE = "00000000-0000-4000-8000-0000000a3303";
const GUEST = "00000000-0000-4000-8000-0000000b3303";
const REQUEST = "00000000-0000-4000-8000-0000000c3303";
const ROW = "00000000-0000-4000-8000-0000000d3303";

const ALL_ON: PaymentSettings = {
  stripe_payments: true,
  pay_cards: true,
  prepayments: true,
  loyalty_cards: true,
  cash_payments: true,
  voucher_welcome: true,
  voucher_200: true,
  voucher_1000: true,
  voucher_5000: true,
  voucher_vip: false,
  guest_check: false,
};

const ACCOUNT: AccountRow = {
  place_id: PLACE,
  stripe_account_id: "acct_place",
  livemode: false,
  account_country: "MX",
  charges_enabled: true,
  details_submitted: true,
  payouts_enabled: true,
  requirements_due: [],
  disabled_reason: null,
};

const base = { settings: ALL_ON, account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null, welcomeUsed: false };

Deno.test("every switched-on voucher sells, Welcome and Small together (MESITA-5336; VIP stays off)", () => {
  const o = offerFrom(base);
  assertEquals(o.sell, ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]);
  assertEquals(o.unavailable, { voucher_vip: "off" });
  assertEquals([o.vouchers_on_sale, o.vouchers_paused, o.preview_voucher], [true, null, "voucher_welcome"]);
  assertEquals(o.test_mode, true);
  assertEquals(o.charges_enabled, true);
  assertEquals(o.mesita_pay, true);
  assertEquals("pay_cards" in o.vouchers, false);
  // The package (MESITA-5134): Small MX$100 +10%, Medium MX$1,000 +15%,
  // Big MX$10,000 +50%, Welcome MX$100 +50%; all in 3 hours.
  assertEquals(o.catalog.voucher_200, { price_cents: 10000, bonus_cents: 1000, credit_cents: 11000, available_after_sec: 0, bonus_after_sec: 10800 });
  assertEquals(o.catalog.voucher_1000, { price_cents: 100000, bonus_cents: 15000, credit_cents: 115000, available_after_sec: 0, bonus_after_sec: 10800 });
  assertEquals(o.catalog.voucher_5000, { price_cents: 1000000, bonus_cents: 500000, credit_cents: 1500000, available_after_sec: 0, bonus_after_sec: 10800 });
  assertEquals(o.catalog.voucher_welcome, { price_cents: 10000, bonus_cents: 5000, credit_cents: 15000, available_after_sec: 0, bonus_after_sec: 10800 });
  // The live package row's numbers win over the fallback.
  assertEquals(offerFrom({ ...base, voucherBonus: { voucher_welcome: 3000 } }).catalog.voucher_welcome.credit_cents, 13000);
  assertEquals("voucher_story" in o.catalog, false);
});

Deno.test("the catalog the client shows is the server's, credit = price + bonus", () => {
  for (const [k, line] of Object.entries(CATALOG_LINES)) {
    const v = VOUCHER_CATALOG[k as keyof typeof VOUCHER_CATALOG];
    assertEquals(line.price_cents, v.price_cents);
    assertEquals(line.credit_cents, line.price_cents + line.bonus_cents);
  }
});

Deno.test("paused stops every sale; Welcome once; an account from the other universe cannot charge", () => {
  assertEquals(offerFrom({ ...base, paused: true }).sell, []);
  assertEquals(offerFrom({ ...base, paused: true }).unavailable.voucher_200, "paused");
  const used = offerFrom({ ...base, welcomeUsed: true });
  assertEquals(used.sell, ["voucher_200", "voucher_1000", "voucher_5000"]);
  assertEquals(used.preview_voucher, "voucher_1000");
  // One Welcome per guest per place (MESITA-5124: "just one").
  assertEquals(used.unavailable.voucher_welcome, "used");
  assertEquals(buyRefusal(used, "voucher_welcome", ACCOUNT)?.code, "welcome_used");
  const live = offerFrom({ ...base, livemode: true });
  assertEquals(live.sell, []);
  assertEquals(live.unavailable.voucher_200, "needs_account");
  assertEquals(live.charges_enabled, false);
  const none = offerFrom({ ...base, account: null });
  assertEquals(none.unavailable.voucher_200, "needs_account");
});

Deno.test("Story is retired (MESITA-4641): a basket naming it is refused with voucher_retired", () => {
  const one = parseBasket({ voucher: "voucher_story" });
  assertEquals(one.ok, false);
  assertEquals(one.ok ? null : one.code, "voucher_retired");
  const mixed = parseBasket({ items: [{ voucher: "voucher_200", qty: 1 }, { voucher: "voucher_story", qty: 1 }] });
  assertEquals(mixed.ok ? null : mixed.code, "voucher_retired");
  assertEquals(parseBasket({ voucher: "voucher_200" }).ok, true);
});

Deno.test("VIP is retired as a voucher (MESITA-4698); Welcome sells again, one a basket (MESITA-5124)", () => {
  const vip = parseBasket({ voucher: "voucher_vip" });
  assertEquals(vip.ok ? null : vip.code, "voucher_retired");
  assertEquals(parseBasket({ voucher: "voucher_welcome" }), { ok: true, items: [{ voucher: "voucher_welcome", qty: 1, expected: null }] });
  // One Welcome a basket: it is once per guest per place.
  assertEquals(parseBasket({ items: [{ voucher: "voucher_welcome", qty: 2 }] }).ok, false);
  // One VIP a basket: it is one each new visit.
  assertEquals(parseBasket({ items: [{ voucher: "voucher_vip", qty: 2 }] }).ok, false);
});

const NOW = new Date("2026-11-22T12:00:00Z");
const MIN_AGO = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

Deno.test("vipRefusal: only the VIP class buys the VIP voucher; the 409 names the guest's own facts", () => {
  assertEquals(VIP_CHECK_MAX_AGE_MS, 3_600_000);
  // A count read 10 minutes ago passes.
  assertEquals(vipRefusal("voucher_vip", { guest_class: "vip", followers: 6000, synced_at: MIN_AGO(10), verified_at: MIN_AGO(5000), emulated: null }, NOW, false), null);
  const regular = vipRefusal("voucher_vip", { guest_class: "regular", followers: 2026, synced_at: MIN_AGO(1), verified_at: MIN_AGO(1), emulated: null }, NOW, false);
  assertEquals(regular?.status, 409);
  assertEquals(regular?.code, "not_vip");
  assertEquals(regular?.error, "The VIP voucher is for guests with an invitation code.");
  assertEquals(regular?.followers, 2026);
  assertEquals(vipRefusal("voucher_vip", null, NOW, false)?.code, "not_vip");
  // Any other voucher passes, whatever the Class.
  assertEquals(vipRefusal("voucher_200", { guest_class: "regular", followers: 0, synced_at: null, verified_at: null, emulated: null }, NOW, false), null);
});

Deno.test("vipRefusal: VIP is checked at claim, the count read within the hour (MESITA-4659)", () => {
  // A stale count: 409 vip_recheck, whatever the class says.
  const stale = vipRefusal("voucher_vip", { guest_class: "vip", followers: 6000, synced_at: MIN_AGO(61), verified_at: MIN_AGO(5000), emulated: null }, NOW, false);
  assertEquals(stale?.status, 409);
  assertEquals(stale?.code, "vip_recheck");
  assertEquals(stale?.error, "Check your Instagram again to claim VIP.");
  assertEquals(stale?.followers, 6000);
  // Never read at all: recheck.
  assertEquals(vipRefusal("voucher_vip", { guest_class: "vip", followers: 6000, synced_at: null, verified_at: null, emulated: null }, NOW, false)?.code, "vip_recheck");
  // A fresh verification after an old Sync counts: the newer of the two.
  assertEquals(vipRefusal("voucher_vip", { guest_class: "vip", followers: 6000, synced_at: MIN_AGO(5000), verified_at: MIN_AGO(3), emulated: null }, NOW, false), null);
  // Exactly one hour old still passes.
  assertEquals(vipRefusal("voucher_vip", { guest_class: "vip", followers: 6000, synced_at: MIN_AGO(60), verified_at: null, emulated: null }, NOW, false), null);
  // Privacy is not an input any more: the guest shape has no privacy field.
  assertEquals("is_private" in ({ guest_class: "vip", followers: 6000, synced_at: null, verified_at: null }), false);
});

Deno.test("vipRefusal: followers, real or emulated, never make a VIP (MESITA-4849)", () => {
  const famous = { guest_class: "regular", followers: 900_000, synced_at: MIN_AGO(5), verified_at: MIN_AGO(5), emulated: null };
  for (const testMode of [false, true]) {
    assertEquals(vipRefusal("voucher_vip", famous, NOW, testMode)?.code, "not_vip");
    assertEquals(vipRefusal("voucher_vip", { ...famous, emulated: 10_000 }, NOW, testMode)?.code, "not_vip");
  }
});

Deno.test("VIP is one each new visit (MESITA-4640)", () => {
  assertEquals(guestReason("voucher_vip", { welcomeUsed: false, perVisitUsed: { voucher_vip: true } }), "needs_visit");
  assertEquals(guestReason("voucher_vip", { welcomeUsed: false, perVisitUsed: { voucher_vip: false } }), null);
  // Welcome is its own gate: once per place, whatever the visits.
  assertEquals(guestReason("voucher_welcome", { welcomeUsed: true }), "used");
  assertEquals(guestReason("voucher_200", { welcomeUsed: true }), null);
});

Deno.test("buyRefusal: codes for every closed door, null for an open one", () => {
  const o = offerFrom(base);
  // Welcome unbought: Small sells too (MESITA-5336).
  assertEquals(buyRefusal(o, "voucher_200", ACCOUNT), null);
  assertEquals(buyRefusal(offerFrom({ ...base, welcomeUsed: true }), "voucher_200", ACCOUNT), null);
  assertEquals(buyRefusal(o, "voucher_5000", ACCOUNT), null);
  assertEquals(buyRefusal(offerFrom({ ...base, paused: true }), "voucher_200", ACCOUNT)?.code, "paused");
  // Welcome is off sale (MESITA-4698): never null.
  assertEquals(buyRefusal(offerFrom({ ...base, welcomeUsed: true }), "voucher_welcome", ACCOUNT) !== null, true);
  assertEquals(buyRefusal(offerFrom({ ...base, account: null }), "voucher_200", null)?.code, "no_account");
  const off = offerFrom({ ...base, settings: { ...ALL_ON, voucher_200: false } });
  assertEquals(buyRefusal(off, "voucher_200", ACCOUNT)?.code, "not_available");
  // Welcome switched off here: Small sells as usual (each offer its own switch).
  const noWelcome = offerFrom({ ...base, settings: { ...ALL_ON, voucher_welcome: false } });
  assertEquals(buyRefusal(noWelcome, "voucher_200", ACCOUNT), null);
  assertEquals(noWelcome.preview_voucher, "voucher_1000");
  // The place sells in pesos; a US account settles in dollars.
  const us = { ...ACCOUNT, account_country: "US" };
  assertEquals(buyRefusal(offerFrom({ ...base, account: us }), "voucher_5000", us)?.code, "currency_mismatch");
  assertEquals(buyRefusal(offerFrom({ ...base, currency: "usd" }), "voucher_5000", ACCOUNT)?.code, "currency_mismatch");
  // Every sellable price clears Stripe's minimum.
  for (const k of o.sell) assertEquals(CATALOG_LINES[k].price_cents >= MIN_CHARGE_CENTS.mxn, true);
});

type Fake = {
  admin: SupabaseClient;
  inserts: Array<Record<string, unknown>>;
  updates: Array<{ patch: Record<string, unknown>; eq: Record<string, unknown> }>;
  /** wallet_open_purchase's calls (MESITA-5134). */
  opens: Array<Record<string, unknown>>;
};

/** A wallet_purchases table of one insert and its updates; the place's
 *  outstanding credit (MESITA-3305's cap) answers `outstanding`, 0 by default. */
/** Mexico's default Credits Limit, MX$100,000 (MESITA-3947). */
const LIMIT = 100_000_00;

function fakeAdmin(opts: {
  insertError?: { code: string; message: string };
  /** A basket's follower insert (MESITA-3841). */
  followerError?: { code: string; message: string };
  existing?: Record<string, unknown> | null;
  outstanding?: number;
  /** place_credit_limit_info's limit_cents; undefined = MX$100,000. */
  limit?: number | null;
  /** place_credit_limit_info's fee_bps (MESITA-5409); undefined = 500. */
  feeBps?: number;
  /** The place's saved offers row (MESITA-4764); undefined = none, the defaults. */
  rates?: Record<string, number> | null;
  /** wallet_open_purchase's answer; undefined = ok with ROW. */
  open?: Record<string, unknown>;
  openError?: { code: string; message: string };
}): Fake {
  const inserts: Fake["inserts"] = [];
  const updates: Fake["updates"] = [];
  const opens: Fake["opens"] = [];
  const admin = {
    rpc: (name: string, args: Record<string, unknown>) => {
      if (name === "place_credit_limit_info") {
        assertEquals(typeof args.p_livemode, "boolean");
        return Promise.resolve({
          data: { limit_cents: opts.limit === undefined ? LIMIT : opts.limit, fee_bps: opts.feeBps ?? 500, tier: "credit_lines" },
          error: null,
        });
      }
      if (name === "wallet_open_purchase") {
        // MESITA-5134: the check and the rows in one locked call.
        opens.push(args);
        if (opts.openError) return Promise.resolve({ data: null, error: opts.openError });
        return Promise.resolve({ data: opts.open ?? { ok: true, purchase_id: ROW }, error: null });
      }
      assertEquals(name, "wallet_place_outstanding");
      return Promise.resolve({ data: opts.outstanding ?? 0, error: null });
    },
    from: (table: string) => {
      if (table === "place_cashback_settings" || table === "cashback_defaults") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () => Promise.resolve({ data: table === "place_cashback_settings" ? opts.rates ?? null : null, error: null }),
        };
        return chain;
      }
      assertEquals(table, "wallet_purchases");
      return {
        insert: (row: Record<string, unknown>) => {
          inserts.push(row);
          if (Array.isArray(row)) return Promise.resolve({ error: opts.followerError ?? null });
          return {
            select: () => ({
              single: () => Promise.resolve(opts.insertError ? { data: null, error: opts.insertError } : { data: { id: ROW }, error: null }),
            }),
          };
        },
        update: (patch: Record<string, unknown>) => {
          const eq: Record<string, unknown> = {};
          const chain = {
            eq: (k: string, v: unknown) => {
              eq[k] = v;
              return chain;
            },
            then: (resolve: (v: { error: null }) => void) => {
              updates.push({ patch, eq });
              resolve({ error: null });
            },
          };
          return chain;
        },
        select: () => {
          const chain = {
            eq: () => chain,
            maybeSingle: () => Promise.resolve({ data: opts.existing ?? null, error: null }),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { admin, inserts, updates, opens };
}

const BUY = {
  consumerId: GUEST,
  email: null,
  place: { id: PLACE, name: "Strana", state: "active", currency: "MXN" },
  account: ACCOUNT,
  voucher: "voucher_200" as const,
  currency: "mxn",
  requestId: REQUEST,
  returnUrl: "https://mesita.ai/place/strana",
  livemode: false,
  nowSec: 1_000_000,
};

Deno.test("a buy opens one `opening` row under the request_id with the price, bonus, fee and account, in one locked call", async () => {
  const fake = fakeAdmin({});
  const r = await openPurchaseRow(fake.admin, BUY);
  assertEquals(r, { ok: true, duplicate: false, purchaseId: ROW });
  assertEquals(fake.opens.length, 1);
  assertEquals(fake.inserts.length, 0, "the rows are written by wallet_open_purchase, never by a bare insert");
  const lead = fake.opens[0].p_lead as Record<string, unknown>;
  assertEquals(lead.request_id, REQUEST);
  assertEquals(lead.stripe_account_id, "acct_place");
  assertEquals(lead.amount_cents, 10000);
  assertEquals(lead.bonus_cents, 1000);
  assertEquals(lead.application_fee_cents, voucherFeeCents("voucher_200"));
  assertEquals(lead.voucher, "voucher_200");
  assertEquals(lead.livemode, false);
  assertEquals(lead.pay_source, "card");
  assertEquals(fake.opens[0].p_followers, []);
  assertEquals(fake.opens[0].p_limit_cents, LIMIT);
});

Deno.test("wallet_open_purchase's answers: duplicate resumes, place_cap refuses, welcome_used on a follower, an error throws", async () => {
  assertEquals(await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "duplicate" } }).admin, BUY), { ok: true, duplicate: true });
  const cap = await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "place_cap" } }).admin, BUY);
  assertEquals(cap.ok === false && [cap.code, cap.error], ["place_cap", "Not that many left. Try fewer."]);
  const used = await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "welcome_used" } }).admin, { ...BUY, voucher: "voucher_welcome", followers: ["voucher_1000"] });
  assertEquals(used.ok === false && used.code, "welcome_used");
  await assertRejects(() => openPurchaseRow(fakeAdmin({ openError: { code: "42501", message: "denied" } }).admin, BUY), Error, "wallet_open_purchase");
});

// ── MESITA-3947: the Credits Limit; MESITA-5134: money in flight ─────────

Deno.test("place_cap: a buy that would take the place past its Credits Limit is refused before the locked call, in test and live alike", async () => {
  // MX$99,900 outstanding + MX$110 of credit from a MX$100 Small = MX$100,010.
  for (const livemode of [false, true]) {
    const fake = fakeAdmin({ outstanding: 99_900_00 });
    const r = await openPurchaseRow(fake.admin, { ...BUY, livemode });
    assertEquals(r.ok === false && r.code, "place_cap");
    assertEquals(fake.opens.length, 0);
  }
  assertEquals(overCreditLimit(99_900_00, "voucher_200", LIMIT), true);
  assertEquals(overCreditLimit(99_890_00, "voucher_200", LIMIT), false);
});

Deno.test("Credits Limit at MX$50,000: three unspent Bigs leave room for no fourth; landing exactly on the limit sells; no limit refuses", async () => {
  const MX50K = 50_000_00;
  // One Big is MX$15,000 of credit.
  assertEquals(overCreditLimit(0, "voucher_5000", MX50K), false);
  assertEquals(overCreditLimit(3 * 15_000_00, "voucher_5000", MX50K), true);
  assertEquals(overCreditLimit(3 * 15_000_00, "voucher_1000", MX50K), false, "MX$5,000 of room: a Medium still fits");
  assertEquals(overCreditLimit(MX50K - 110_00, "voucher_200", MX50K), false);
  assertEquals(overCreditLimit(MX50K - 109_00, "voucher_200", MX50K), true);
  const big = fakeAdmin({ limit: MX50K, outstanding: 3 * 15_000_00 });
  const r = await openPurchaseRow(big.admin, { ...BUY, voucher: "voucher_5000" });
  assertEquals(r.ok === false && r.code, "place_cap");
  assertEquals(overCreditLimit(0, "voucher_200", null), true);
  assertEquals(overCreditLimit(0, "voucher_200", 0), true);
  // USD: a US$5 Small gives US$5.50 of credit.
  assertEquals(overCreditLimit(10_000_00 - 5_50, "voucher_200", 10_000_00, "usd"), false);
  assertEquals(overCreditLimit(10_000_00 - 5_49, "voucher_200", 10_000_00, "usd"), true);
  // Settlement: over the limit is kept and logged (MESITA-5134).
  assertEquals(settledOverLimit(MX50K + 1, MX50K), true);
  assertEquals(settledOverLimit(MX50K, MX50K), false);
  assertEquals(settledOverLimit(1, null), false);
});

Deno.test("the mark (MESITA-3408) is taken before the pause, so it matches the list rows", () => {
  const onlySmall: PaymentSettings = { ...ALL_ON, pay_cards: false, voucher_welcome: false, voucher_1000: false, voucher_5000: false, voucher_vip: false };
  assertEquals(offerFrom({ ...base, settings: onlySmall }).mesita_pay, true);
  assertEquals(offerFrom({ ...base, settings: onlySmall, paused: true }).mesita_pay, true);
  const onlyWelcome: PaymentSettings = { ...onlySmall, voucher_200: false, voucher_welcome: true };
  assertEquals(offerFrom({ ...base, settings: onlyWelcome }).mesita_pay, true);
  const nothing: PaymentSettings = { ...onlySmall, voucher_200: false };
  assertEquals(offerFrom({ ...base, settings: nothing }).mesita_pay, false);
});

// ── MESITA-5134: one Prepay flag, each voucher its own switch ─────────────

Deno.test("vouchers_on_sale: a voucher switched on and Stripe charging; Cashback alone never; why not, in one word", () => {
  const none: PaymentSettings = { ...ALL_ON, voucher_welcome: false, voucher_200: false, voucher_1000: false, voucher_5000: false };
  const only = (k: keyof PaymentSettings): PaymentSettings => ({ ...none, [k]: true });
  for (const k of ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const) {
    assertEquals(offerFrom({ ...base, settings: only(k) }).vouchers_on_sale, true, k);
  }
  // Each voucher sells without Cashback (loyalty_cards is Cashback's switch only).
  assertEquals(offerFrom({ ...base, settings: { ...only("voucher_1000"), loyalty_cards: false } }).sell, ["voucher_1000"]);
  const o = offerFrom({ ...base, settings: { ...none, loyalty_cards: true } });
  assertEquals([o.vouchers_on_sale, o.vouchers_paused, o.preview_voucher], [false, "off", null]);
  assertEquals(offerFrom({ ...base, account: null }).vouchers_paused, "stripe");
  assertEquals(offerFrom({ ...base, paused: true }).vouchers_paused, "paused");
  // The Credits Limit: the cheapest voucher on sale no longer fits.
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 50_000_00 - 100_00, limitCents: 50_000_00 } }).vouchers_paused, "limit");
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 50_000_00 - 150_00, limitCents: 50_000_00 } }).vouchers_on_sale, true);
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 0, limitCents: null } }).vouchers_paused, "limit");
  // A failed room read keeps the page offering (the buy door re-checks).
  assertEquals(offerFrom({ ...base, room: null }).vouchers_on_sale, true);
});

Deno.test("the preview order is Welcome, Medium, Small, Big: the first on sale", () => {
  assertEquals(PREVIEW_ORDER, ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_5000"]);
  assertEquals(previewVoucher(["voucher_200", "voucher_1000", "voucher_5000"]), "voucher_1000");
  assertEquals(previewVoucher(["voucher_5000", "voucher_200"]), "voucher_200");
  assertEquals(previewVoucher(["voucher_5000"]), "voucher_5000");
  assertEquals(previewVoucher(["voucher_vip"]), null);
  assertEquals(previewVoucher([]), null);
});

Deno.test("priceChanged: every line's expected_cents must be today's price and credit; else the current lines", () => {
  const lines = offerFrom(base).catalog;
  const big = { price_cents: 1_000_000, credit_cents: 1_500_000 };
  assertEquals(priceChanged([{ voucher: "voucher_5000", qty: 1, expected: big }], lines), null);
  // An old bundle that still shows Big at MX$5,000 +30%.
  const stale = priceChanged([{ voucher: "voucher_5000", qty: 1, expected: { price_cents: 500_000, credit_cents: 650_000 } }], lines);
  assertEquals(stale, [{ voucher: "voucher_5000", qty: 1, price_cents: 1_000_000, bonus_cents: 500_000, credit_cents: 1_500_000 }]);
  // No expected_cents at all counts as changed; a changed bonus alone too.
  assertEquals(priceChanged([{ voucher: "voucher_1000", qty: 2 }], lines)?.length, 1);
  assertEquals(priceChanged([{ voucher: "voucher_1000", qty: 1, expected: { price_cents: 100_000, credit_cents: 120_000 } }], lines) !== null, true);
  // The body's shape: expected_cents on each item, or beside the old voucher field.
  const parsed = parseBasket({ items: [{ voucher: "voucher_1000", qty: 2, expected_cents: { price_cents: 100_000, credit_cents: 115_000 } }] });
  assertEquals(parsed.ok && parsed.items, [{ voucher: "voucher_1000", qty: 2, expected: { price_cents: 100_000, credit_cents: 115_000 } }]);
  const single = parseBasket({ voucher: "voucher_welcome", expected_cents: { price_cents: 10_000, credit_cents: 15_000 } });
  assertEquals(single.ok && priceChanged(single.items, lines), null);
  const junk = parseBasket({ items: [{ voucher: "voucher_1000", qty: 1, expected_cents: { price_cents: "100000" } }] });
  assertEquals(junk.ok && junk.items[0].expected, null);
});

// ── The basket (MESITA-3841) ───────────────────────────────────────────────

Deno.test("parseBasket: the old voucher field is a basket of one; qty 1..5; one Welcome, VIP and Big (MESITA-5134); no key twice", () => {
  assertEquals(parseBasket({ voucher: "voucher_200" }), { ok: true, items: [{ voucher: "voucher_200", qty: 1, expected: null }] });
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 2 }, { voucher: "voucher_1000", qty: 1 }] }).ok, true);
  assertEquals(parseBasket({ voucher: "bogus" }).ok, false);
  assertEquals(parseBasket({ items: [] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 6 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 0 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 1.5 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_welcome", qty: 2 }] }).ok, false);
  // One Big per purchase.
  const twoBigs = parseBasket({ items: [{ voucher: "voucher_5000", qty: 2 }] });
  assertEquals(twoBigs.ok ? null : twoBigs.error, "qty must be a whole number from 1 to 1");
  assertEquals(parseBasket({ items: [{ voucher: "voucher_5000", qty: 1 }, { voucher: "voucher_1000", qty: 5 }] }).ok, true);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_vip", qty: 2 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 1 }, { voucher: "voucher_200", qty: 1 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "nope", qty: 1 }] }).ok, false);
});

Deno.test("basketUnits: one unit per row, Welcome then VIP leads; sameUnits compares baskets as multisets", () => {
  const units = basketUnits([{ voucher: "voucher_200", qty: 2 }, { voucher: "voucher_vip", qty: 1 }, { voucher: "voucher_1000", qty: 1 }]);
  assertEquals(units, ["voucher_vip", "voucher_200", "voucher_200", "voucher_1000"]);
  const both = basketUnits([{ voucher: "voucher_vip", qty: 1 }, { voucher: "voucher_200", qty: 1 }, { voucher: "voucher_welcome", qty: 1 }]);
  assertEquals(both, ["voucher_welcome", "voucher_vip", "voucher_200"]);
  assertEquals(sameUnits(["voucher_200", "voucher_1000"], ["voucher_1000", "voucher_200"]), true);
  assertEquals(sameUnits(["voucher_200"], ["voucher_200", "voucher_200"]), false);
  assertEquals(sameUnits([], []), true);
});

Deno.test("the Credits Limit counts the whole basket's credit", () => {
  // 2× Small (MX$110 credit each) + Medium (MX$1,150): MX$1,370.
  const basket = ["voucher_200", "voucher_200", "voucher_1000"] as const;
  assertEquals(overCreditLimit(LIMIT - 1_370_00, basket, LIMIT), false);
  assertEquals(overCreditLimit(LIMIT - 1_369_00, basket, LIMIT), true);
});

Deno.test("a basket's rows: the lead under the request_id, one follower per other unit, all in the one locked call", async () => {
  const fake = fakeAdmin({});
  const r = await openPurchaseRow(fake.admin, { ...BUY, followers: ["voucher_200", "voucher_1000"] });
  assertEquals(r, { ok: true, duplicate: false, purchaseId: ROW });
  assertEquals(fake.opens.length, 1);
  const followers = fake.opens[0].p_followers as Array<Record<string, unknown>>;
  assertEquals(followers.map((f) => [f.voucher, f.amount_cents, f.bonus_cents, "request_id" in f]), [
    ["voucher_200", 10000, 1000, false],
    ["voucher_1000", 100000, 15000, false],
  ]);
});

Deno.test("a basket the Credits Limit refuses opens nothing", async () => {
  const capped = fakeAdmin({ outstanding: LIMIT - 200_00 });
  const r = await openPurchaseRow(capped.admin, { ...BUY, followers: ["voucher_200"] });
  assertEquals(r.ok === false && r.code, "place_cap");
  assertEquals(capped.opens.length, 0);
});

Deno.test("a basket's metadata names the lead and carries the sums; a single voucher's is unchanged", () => {
  const one = voucherMetadata({ purchaseId: ROW, placeId: PLACE, consumerId: GUEST, voucher: "voucher_200" });
  assertEquals(one, {
    mesita_kind: "wallet_voucher",
    purchase_id: ROW,
    place_id: PLACE,
    consumer_id: GUEST,
    voucher: "voucher_200",
    amount_cents: "10000",
    bonus_cents: "1000",
  });
  const many = voucherMetadata({ purchaseId: ROW, placeId: PLACE, consumerId: GUEST, voucher: "voucher_200", followers: ["voucher_200", "voucher_1000"] });
  assertEquals(many.purchase_id, ROW);
  assertEquals(many.amount_cents, "120000");
  assertEquals(many.bonus_cents, "17000");
  assertEquals(many.basket, "3");
  assertEquals(many.basket_items, "voucher_200x2,voucher_1000x1");
});

// MESITA-4207: the list rows' chips drop what THIS guest already used, by
// the same rule as the place screen's Offers (offerFrom).
Deno.test("list rows: guestSell drops Welcome used here and a per-visit voucher spent this visit, like offerFrom", () => {
  const sell = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000", "voucher_vip"] as const;
  const vipOn = { ...base, settings: { ...ALL_ON, voucher_vip: true } };
  const blocks = guestBlocksFrom(
    [
      { place_id: "a", voucher: "voucher_story" },
      { place_id: "e", voucher: "voucher_welcome" },
      { place_id: "b", voucher: "voucher_vip" },
      { place_id: "c", voucher: "voucher_vip" },
      { place_id: "c", voucher: "voucher_vip" },
    ],
    [{ place_id: "c" }, { place_id: "d" }],
  );
  // a: a Story bought before MESITA-4642 blocks nothing; Small sells beside
  // an unbought Welcome (MESITA-5336).
  assertEquals(guestSell(sell, blocks.get("a")), [...sell]);
  // b: one VIP, no visit yet: spent until the guest pays a bill here.
  assertEquals(guestSell(sell, blocks.get("b")), ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]);
  // e: Welcome bought here; VIP still open (no VIP bought).
  assertEquals(guestSell(sell, blocks.get("e")), ["voucher_200", "voucher_1000", "voucher_5000", "voucher_vip"]);
  // c: two VIPs, one visit: spent.
  assertEquals(blocks.get("c")?.perVisitUsed.voucher_vip, true);
  // d: a visit and no purchase: nothing blocked, no entry.
  assertEquals(blocks.has("d"), false);
  assertEquals(guestSell(sell, blocks.get("d")), [...sell]);
  // Same answer as the place screen's offer for every place.
  for (const id of ["a", "b", "c", "d", "e"]) {
    const g = blocks.get(id);
    const o = offerFrom({ ...vipOn, welcomeUsed: g?.welcomeUsed ?? false, perVisitUsed: g?.perVisitUsed });
    // VIP is off sale everywhere since MESITA-4698; Welcome sells (MESITA-5124).
    assertEquals(guestSell(sell, g).filter((k) => k !== "voucher_vip"), o.sell);
  }
});

Deno.test("list rows: one VIP per visit opens again after a visit (MESITA-3463, MESITA-4207)", () => {
  const blocks = guestBlocksFrom([{ place_id: "p", voucher: "voucher_vip" }], [{ place_id: "p" }]);
  assertEquals(blocks.get("p"), { welcomeUsed: false, perVisitUsed: { voucher_vip: false } });
  assertEquals(guestSell(["voucher_vip"], blocks.get("p")), ["voucher_vip"]);
});

// MESITA-5300: the stock is the place's room under its Credits Limit.
Deno.test("offer stock: what fits is exactly what the buy door lets through", () => {
  const lines = catalogLines("mxn");
  const room = { outstandingCents: 3_475_600, limitCents: 5_000_000 };
  const left = vouchersLeft(room, lines)!;
  for (const k of ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const) {
    const n = left[k];
    assertEquals(overCreditLimit(room.outstandingCents, Array(n).fill(k), room.limitCents, "mxn"), false, `${k}: ${n} fit`);
    assertEquals(overCreditLimit(room.outstandingCents, Array(n + 1).fill(k), room.limitCents, "mxn"), true, `${k}: ${n + 1} do not`);
  }
});

Deno.test("offer stock: plenty, few, sold out; capped by the basket", () => {
  const lines = catalogLines("mxn");
  const big = lines.voucher_5000.credit_cents;
  const s = offerStock({ outstandingCents: 0, limitCents: big + 100 }, lines)!;
  assertEquals(s.voucher_5000, { state: "few", max_qty: 1 });
  assertEquals(s.voucher_200?.state, "plenty");
  assertEquals(s.voucher_200?.max_qty, BASKET_MAX_QTY);
  const none = offerStock({ outstandingCents: 0, limitCents: 0 }, lines)!;
  assertEquals(none.voucher_1000, { state: "sold_out", max_qty: 0 });
  // A null limit refuses every buy, so nothing fits; an unknown room says nothing.
  assertEquals(offerStock({ outstandingCents: 0, limitCents: null }, lines)?.voucher_200?.state, "sold_out");
  assertEquals(offerStock(null, lines), null);
});

Deno.test("MESITA-5409: the fee is the place's (place_credit_limit_info.fee_bps), on the price only, rounded down", async () => {
  const fake = fakeAdmin({ feeBps: 1000 });
  const r = await openPurchaseRow(fake.admin, BUY);
  assertEquals(r.ok, true);
  const lead = fake.opens[0].p_lead as Record<string, unknown>;
  assertEquals(lead.application_fee_cents, voucherFeeCents("voucher_200", "mxn", 1000));
  assertEquals(lead.application_fee_cents, Math.floor((lead.amount_cents as number) * 1000 / 10000));
});

Deno.test("MESITA-5409: a place with no credit line (limit 0) cannot sell", async () => {
  const fake = fakeAdmin({ limit: 0 });
  const r = await openPurchaseRow(fake.admin, BUY);
  assertEquals(r.ok, false);
  assertEquals(fake.opens.length, 0);
});
