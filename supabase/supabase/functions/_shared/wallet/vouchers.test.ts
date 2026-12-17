// MESITA-3303 — the money rules of selling a voucher: who can buy what, why
// not, and the `opening` row a buy writes (the Checkout went with MESITA-4065;
// the saved-card charge is voucher-card.test.ts).

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MIN_CHARGE_CENTS, VOUCHER_CATALOG, voucherPricesFrom } from "./money.ts";
import { voucherFeeCents } from "./fee.ts";
import { readVoucherPrices } from "./cashback.ts";
import type { AccountRow } from "../business/payments.ts";
import type { PaymentSettings } from "../business/payments-settings.ts";
import { PREVIEW_ORDER, previewVoucher } from "./money-state.ts";
import { moneyConfigFrom } from "./money-config.ts";
import { guestSell, offerFrom, voucherName, catalogLines, vouchersLeft, offerStock, placeCredit } from "./vouchers.ts";
import { basketUnits, parseBasket, sameUnits, BASKET_MAX_QTY } from "./voucher-basket.ts";
import { buyRefusal, openPurchaseRow, overCreditLimit, priceChanged, voucherMetadata } from "./voucher-open.ts";
import { settledOverLimit } from "./voucher-limit.ts";

/** The pesos' catalog at the code's seed prices. */
const CATALOG_LINES = catalogLines("mxn");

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
  bids: true,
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

const base = { settings: ALL_ON, account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null };

Deno.test("every switched-on voucher sells but Welcome and Medium, gone for the MVP (MESITA-6212, MESITA-6667)", () => {
  const o = offerFrom(base);
  assertEquals(o.sell, ["voucher_200", "voucher_5000"]);
  assertEquals(o.unavailable, {});
  assertEquals([o.vouchers_on_sale, o.vouchers_paused, o.preview_voucher], [true, null, "voucher_5000"]);
  assertEquals(o.test_mode, true);
  assertEquals(o.charges_enabled, true);
  assertEquals(o.mesita_pay, true);
  assertEquals("pay_cards" in o.vouchers, false);
  // The package (MESITA-6667): Small MX$200 +10% and Big MX$2,000 +20% sell;
  // Medium MX$1,000 +20% and Welcome MX$200 +50% keep their lines, off sale;
  // all in 3 hours.
  assertEquals(o.catalog.voucher_200, { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 0, bonus_after_sec: 10800 });
  assertEquals(o.catalog.voucher_1000, { price_cents: 100000, bonus_cents: 20000, credit_cents: 120000, available_after_sec: 0, bonus_after_sec: 10800 });
  assertEquals(o.catalog.voucher_5000, { price_cents: 200000, bonus_cents: 40000, credit_cents: 240000, available_after_sec: 0, bonus_after_sec: 10800 });
  assertEquals(o.catalog.voucher_welcome, { price_cents: 20000, bonus_cents: 10000, credit_cents: 30000, available_after_sec: 0, bonus_after_sec: 10800 });
  // The live package row's numbers win over the fallback.
  assertEquals(offerFrom({ ...base, voucherBonus: { voucher_welcome: 3000 } }).catalog.voucher_welcome.credit_cents, 26000);
  assertEquals("voucher_story" in o.catalog, false);
  assertEquals("voucher_vip" in o.catalog, false);
});

Deno.test("the catalog the client shows is the server's, credit = price + bonus", () => {
  for (const [k, line] of Object.entries(CATALOG_LINES)) {
    const v = VOUCHER_CATALOG[k as keyof typeof VOUCHER_CATALOG];
    assertEquals(line.price_cents, v.price_cents);
    assertEquals(line.credit_cents, line.price_cents + line.bonus_cents);
  }
});

Deno.test("paused stops every sale; an account from the other universe cannot charge", () => {
  assertEquals(offerFrom({ ...base, paused: true }).sell, []);
  assertEquals(offerFrom({ ...base, paused: true }).unavailable.voucher_200, "paused");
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

Deno.test("VIP is deleted (MESITA-5455): an old client's buy reads voucher_retired; Welcome still parses, one a basket (the offer refuses it, MESITA-6212)", () => {
  const vip = parseBasket({ voucher: "voucher_vip" });
  assertEquals(vip.ok ? null : vip.code, "voucher_retired");
  assertEquals(parseBasket({ voucher: "voucher_welcome" }), { ok: true, items: [{ voucher: "voucher_welcome", qty: 1, expected: null }] });
  // One Welcome a basket: it is once per guest per place.
  assertEquals(parseBasket({ items: [{ voucher: "voucher_welcome", qty: 2 }] }).ok, false);
});

Deno.test("buyRefusal: codes for every closed door, null for an open one", () => {
  const o = offerFrom(base);
  assertEquals(buyRefusal(o, "voucher_200", ACCOUNT), null);
  assertEquals(buyRefusal(o, "voucher_5000", ACCOUNT), null);
  assertEquals(buyRefusal(offerFrom({ ...base, paused: true }), "voucher_200", ACCOUNT)?.code, "paused");
  // Welcome is off sale (MESITA-6212): never null.
  assertEquals(buyRefusal(o, "voucher_welcome", ACCOUNT)?.code, "not_available");
  // Medium is off sale too (MESITA-6667), whatever its stored switch reads.
  assertEquals(buyRefusal(o, "voucher_1000", ACCOUNT)?.code, "not_available");
  assertEquals(buyRefusal(offerFrom({ ...base, account: null }), "voucher_200", null)?.code, "no_account");
  const off = offerFrom({ ...base, settings: { ...ALL_ON, voucher_200: false } });
  assertEquals(buyRefusal(off, "voucher_200", ACCOUNT)?.code, "not_available");
  // Welcome switched off here: Small sells as usual (each offer its own switch).
  const noWelcome = offerFrom({ ...base, settings: { ...ALL_ON, voucher_welcome: false } });
  assertEquals(buyRefusal(noWelcome, "voucher_200", ACCOUNT), null);
  assertEquals(noWelcome.preview_voucher, "voucher_5000");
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
  /** The package row's price columns (MESITA-5551); undefined = no row, the
   *  code's prices. A function is called at each read (a save in between). */
  prices?: Record<string, unknown> | (() => Record<string, unknown> | null);
  /** The price read's error (MESITA-5551). */
  pricesError?: { code: string; message: string };
  /** wallet_open_purchase's answer; undefined = ok with ROW. */
  open?: Record<string, unknown>;
  openError?: { code: string; message: string };
  /** MESITA-5783: the buyer's Auth phone as the buy reads it; undefined =
   *  a verified +52 81 2568 0835 with a handle and a photo. */
  authPhone?: string | null;
}): Fake {
  const inserts: Fake["inserts"] = [];
  const updates: Fake["updates"] = [];
  const opens: Fake["opens"] = [];
  const admin = {
    auth: {
      admin: {
        getUserById: (id: string) =>
          Promise.resolve({ data: { user: { id, phone: opts.authPhone === undefined ? "528125680835" : opts.authPhone } }, error: null }),
      },
    },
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
        let priceRead = false;
        const chain = {
          select: (cols?: string) => {
            priceRead = table === "cashback_defaults" && String(cols ?? "").includes("voucher_base_cents");
            return chain;
          },
          eq: () => chain,
          maybeSingle: () => {
            if (priceRead) {
              if (opts.pricesError) return Promise.resolve({ data: null, error: opts.pricesError });
              return Promise.resolve({ data: (typeof opts.prices === "function" ? opts.prices() : opts.prices) ?? null, error: null });
            }
            return Promise.resolve({ data: table === "place_cashback_settings" ? opts.rates ?? null : null, error: null });
          },
        };
        return chain;
      }
      if (table === "app_config") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () => Promise.resolve({ data: { feature_flags: {} }, error: null }),
        };
        return chain;
      }
      if (table === "consumers") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () =>
            Promise.resolve({
              data: { phone: "+528125680835", avatar_url: "https://cdn.mesita.ai/a.jpg", consumer_instagram: { instagram_handle: "ana" } },
              error: null,
            }),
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
  assertEquals(lead.amount_cents, 20000);
  assertEquals(lead.bonus_cents, 2000);
  assertEquals(lead.application_fee_cents, voucherFeeCents("voucher_200"));
  assertEquals(lead.voucher, "voucher_200");
  assertEquals(lead.livemode, false);
  assertEquals(lead.pay_source, "card");
  assertEquals(fake.opens[0].p_followers, []);
  assertEquals(fake.opens[0].p_limit_cents, LIMIT);
});

Deno.test("wallet_open_purchase's answers: duplicate resumes, place_cap refuses, welcome_used on a follower, an error throws", async () => {
  assertEquals(await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "duplicate" } }).admin, BUY), { ok: true, duplicate: true });
  // MESITA-5848: the guest's open purchase of the same units under another request_id.
  assertEquals(
    await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "duplicate", purchase_id: ROW, twin: true } }).admin, BUY),
    { ok: true, duplicate: true, twinId: ROW },
  );
  const cap = await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "place_cap" } }).admin, BUY);
  assertEquals(cap.ok === false && [cap.code, cap.error], ["place_cap", "Not that many left. Try fewer."]);
  // An old answer still reads honestly (no Welcome row opens since MESITA-6212).
  const used = await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "welcome_used" } }).admin, { ...BUY, followers: ["voucher_5000"] });
  assertEquals(used.ok === false && used.code, "welcome_used");
  await assertRejects(() => openPurchaseRow(fakeAdmin({ openError: { code: "42501", message: "denied" } }).admin, BUY), Error, "wallet_open_purchase");
});

// ── MESITA-3947: the Credits Limit; MESITA-5134: money in flight ─────────

Deno.test("place_cap: a buy that would take the place past its Credits Limit is refused before the locked call, in test and live alike", async () => {
  // MX$99,900 outstanding + MX$220 of credit from a MX$200 Small = MX$100,120.
  for (const livemode of [false, true]) {
    const fake = fakeAdmin({ outstanding: 99_900_00 });
    const r = await openPurchaseRow(fake.admin, { ...BUY, livemode });
    assertEquals(r.ok === false && r.code, "place_cap");
    assertEquals(fake.opens.length, 0);
  }
  assertEquals(overCreditLimit(99_900_00, "voucher_200", LIMIT), true);
  assertEquals(overCreditLimit(99_781_00, "voucher_200", LIMIT), true);
  assertEquals(overCreditLimit(99_780_00, "voucher_200", LIMIT), false);
});

Deno.test("Credits Limit at MX$50,000: twenty unspent Bigs leave room for no twenty-first; landing exactly on the limit sells; no limit refuses", async () => {
  const MX50K = 50_000_00;
  // One Big is MX$2,400 of credit.
  assertEquals(overCreditLimit(0, "voucher_5000", MX50K), false);
  assertEquals(overCreditLimit(19 * 2_400_00, "voucher_5000", MX50K), false);
  assertEquals(overCreditLimit(20 * 2_400_00, "voucher_5000", MX50K), true);
  assertEquals(overCreditLimit(20 * 2_400_00, "voucher_200", MX50K), false, "MX$2,000 of room: a Small still fits");
  assertEquals(overCreditLimit(MX50K - 220_00, "voucher_200", MX50K), false);
  assertEquals(overCreditLimit(MX50K - 219_00, "voucher_200", MX50K), true);
  const big = fakeAdmin({ limit: MX50K, outstanding: 20 * 2_400_00 });
  const r = await openPurchaseRow(big.admin, { ...BUY, voucher: "voucher_5000" });
  assertEquals(r.ok === false && r.code, "place_cap");
  assertEquals(overCreditLimit(0, "voucher_200", null), true);
  assertEquals(overCreditLimit(0, "voucher_200", 0), true);
  // USD: a US$10 Small gives US$11 of credit.
  assertEquals(overCreditLimit(10_000_00 - 11_00, "voucher_200", 10_000_00, "usd"), false);
  assertEquals(overCreditLimit(10_000_00 - 10_99, "voucher_200", 10_000_00, "usd"), true);
  // Settlement: over the limit is kept and logged (MESITA-5134).
  assertEquals(settledOverLimit(MX50K + 1, MX50K), true);
  assertEquals(settledOverLimit(MX50K, MX50K), false);
  assertEquals(settledOverLimit(1, null), false);
});

Deno.test("the mark (MESITA-3408) is taken before the pause, so it matches the list rows", () => {
  const onlySmall: PaymentSettings = { ...ALL_ON, pay_cards: false, voucher_welcome: false, voucher_1000: false, voucher_5000: false };
  assertEquals(offerFrom({ ...base, settings: onlySmall }).mesita_pay, true);
  assertEquals(offerFrom({ ...base, settings: onlySmall, paused: true }).mesita_pay, true);
  const onlyWelcome: PaymentSettings = { ...onlySmall, voucher_200: false, voucher_welcome: true };
  // MESITA-6212: a stored Welcome switch sells nothing, so no mark.
  assertEquals(offerFrom({ ...base, settings: onlyWelcome }).mesita_pay, false);
  const nothing: PaymentSettings = { ...onlySmall, voucher_200: false };
  assertEquals(offerFrom({ ...base, settings: nothing }).mesita_pay, false);
});

// ── MESITA-5134: one Prepay flag, each voucher its own switch ─────────────

Deno.test("vouchers_on_sale: a voucher switched on and Stripe charging; Cashback alone never; why not, in one word", () => {
  const none: PaymentSettings = { ...ALL_ON, voucher_welcome: false, voucher_200: false, voucher_1000: false, voucher_5000: false };
  const only = (k: keyof PaymentSettings): PaymentSettings => ({ ...none, [k]: true });
  for (const k of ["voucher_200", "voucher_5000"] as const) {
    assertEquals(offerFrom({ ...base, settings: only(k) }).vouchers_on_sale, true, k);
  }
  // MESITA-6212, MESITA-6667: Welcome alone, or Medium alone, sells nothing; the place reads off.
  assertEquals(offerFrom({ ...base, settings: only("voucher_welcome") }).vouchers_paused, "off");
  assertEquals(offerFrom({ ...base, settings: only("voucher_1000") }).vouchers_paused, "off");
  assertEquals(offerFrom({ ...base, settings: only("voucher_1000") }).sell, []);
  // Each voucher sells without Cashback (loyalty_cards is Cashback's switch only).
  assertEquals(offerFrom({ ...base, settings: { ...only("voucher_5000"), loyalty_cards: false } }).sell, ["voucher_5000"]);
  const o = offerFrom({ ...base, settings: { ...none, loyalty_cards: true } });
  assertEquals([o.vouchers_on_sale, o.vouchers_paused, o.preview_voucher], [false, "off", null]);
  assertEquals(offerFrom({ ...base, account: null }).vouchers_paused, "stripe");
  assertEquals(offerFrom({ ...base, paused: true }).vouchers_paused, "paused");
  // The Credits Limit: the cheapest voucher on sale no longer fits.
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 50_000_00 - 100_00, limitCents: 50_000_00 } }).vouchers_paused, "limit");
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 50_000_00 - 220_00, limitCents: 50_000_00 } }).vouchers_on_sale, true);
  // No live credit line is not Sold out (MESITA-5744): its own word.
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 0, limitCents: null } }).vouchers_paused, "no_line");
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 0, limitCents: 0 } }).vouchers_paused, "no_line");
  // A failed room read keeps the page offering (the buy door re-checks).
  assertEquals(offerFrom({ ...base, room: null }).vouchers_on_sale, true);
});

Deno.test("the preview order is Big, Small: the first on sale; never Welcome (MESITA-6212); Medium is last and never on sale (MESITA-6667)", () => {
  assertEquals(PREVIEW_ORDER, ["voucher_5000", "voucher_200", "voucher_1000"]);
  assertEquals(previewVoucher(["voucher_welcome"]), null);
  assertEquals(previewVoucher(["voucher_200", "voucher_5000"]), "voucher_5000");
  assertEquals(previewVoucher(["voucher_200"]), "voucher_200");
  assertEquals(previewVoucher(["voucher_5000"]), "voucher_5000");
  assertEquals(previewVoucher([]), null);
});

Deno.test("priceChanged: every line's expected_cents must be today's price and credit; else the current lines", () => {
  const lines = offerFrom(base).catalog;
  const big = { price_cents: 200_000, credit_cents: 240_000 };
  assertEquals(priceChanged([{ voucher: "voucher_5000", qty: 1, expected: big }], lines), null);
  // An old bundle that still shows Big at MX$10,000 +50%.
  const stale = priceChanged([{ voucher: "voucher_5000", qty: 1, expected: { price_cents: 1_000_000, credit_cents: 1_500_000 } }], lines);
  assertEquals(stale, [{ voucher: "voucher_5000", qty: 1, price_cents: 200_000, bonus_cents: 40_000, credit_cents: 240_000 }]);
  // No expected_cents at all counts as changed; a changed bonus alone too.
  assertEquals(priceChanged([{ voucher: "voucher_1000", qty: 2 }], lines)?.length, 1);
  assertEquals(priceChanged([{ voucher: "voucher_1000", qty: 1, expected: { price_cents: 100_000, credit_cents: 115_000 } }], lines) !== null, true);
  // The body's shape: expected_cents on each item, or beside the old voucher field.
  const parsed = parseBasket({ items: [{ voucher: "voucher_1000", qty: 2, expected_cents: { price_cents: 100_000, credit_cents: 115_000 } }] });
  assertEquals(parsed.ok && parsed.items, [{ voucher: "voucher_1000", qty: 2, expected: { price_cents: 100_000, credit_cents: 115_000 } }]);
  const single = parseBasket({ voucher: "voucher_welcome", expected_cents: { price_cents: 20_000, credit_cents: 30_000 } });
  assertEquals(single.ok && priceChanged(single.items, lines), null);
  const junk = parseBasket({ items: [{ voucher: "voucher_1000", qty: 1, expected_cents: { price_cents: "100000" } }] });
  assertEquals(junk.ok && junk.items[0].expected, null);
});

// ── The basket (MESITA-3841) ───────────────────────────────────────────────

Deno.test("parseBasket: the old voucher field is a basket of one; qty 1..5; one Welcome; no key twice", () => {
  assertEquals(parseBasket({ voucher: "voucher_200" }), { ok: true, items: [{ voucher: "voucher_200", qty: 1, expected: null }] });
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 2 }, { voucher: "voucher_1000", qty: 1 }] }).ok, true);
  assertEquals(parseBasket({ voucher: "bogus" }).ok, false);
  assertEquals(parseBasket({ items: [] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 6 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 0 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 1.5 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_welcome", qty: 2 }] }).ok, false);
  // MESITA-7238: up to five Bigs, never six.
  assertEquals(parseBasket({ items: [{ voucher: "voucher_5000", qty: 5 }] }).ok, true);
  const sixBigs = parseBasket({ items: [{ voucher: "voucher_5000", qty: 6 }] });
  assertEquals(sixBigs.ok ? null : sixBigs.error, "qty must be a whole number from 1 to 5");
  assertEquals(parseBasket({ items: [{ voucher: "voucher_5000", qty: 1 }, { voucher: "voucher_1000", qty: 5 }] }).ok, true);
  assertEquals(parseBasket({ items: [{ voucher: "voucher_200", qty: 1 }, { voucher: "voucher_200", qty: 1 }] }).ok, false);
  assertEquals(parseBasket({ items: [{ voucher: "nope", qty: 1 }] }).ok, false);
});

Deno.test("basketUnits: one unit per row, Welcome leads; sameUnits compares baskets as multisets", () => {
  const units = basketUnits([{ voucher: "voucher_1000", qty: 1 }, { voucher: "voucher_200", qty: 2 }]);
  assertEquals(units, ["voucher_200", "voucher_200", "voucher_1000"]);
  const both = basketUnits([{ voucher: "voucher_200", qty: 1 }, { voucher: "voucher_welcome", qty: 1 }]);
  assertEquals(both, ["voucher_welcome", "voucher_200"]);
  assertEquals(sameUnits(["voucher_200", "voucher_1000"], ["voucher_1000", "voucher_200"]), true);
  assertEquals(sameUnits(["voucher_200"], ["voucher_200", "voucher_200"]), false);
  assertEquals(sameUnits([], []), true);
});

Deno.test("the Credits Limit counts the whole basket's credit", () => {
  // 2× Small (MX$220 credit each) + Big (MX$2,400): MX$2,840.
  const basket = ["voucher_200", "voucher_200", "voucher_5000"] as const;
  assertEquals(overCreditLimit(LIMIT - 2_840_00, basket, LIMIT), false);
  assertEquals(overCreditLimit(LIMIT - 2_839_00, basket, LIMIT), true);
});

Deno.test("a basket's rows: the lead under the request_id, one follower per other unit, all in the one locked call", async () => {
  const fake = fakeAdmin({});
  const r = await openPurchaseRow(fake.admin, { ...BUY, followers: ["voucher_200", "voucher_5000"] });
  assertEquals(r, { ok: true, duplicate: false, purchaseId: ROW });
  assertEquals(fake.opens.length, 1);
  const followers = fake.opens[0].p_followers as Array<Record<string, unknown>>;
  assertEquals(followers.map((f) => [f.voucher, f.amount_cents, f.bonus_cents, "request_id" in f]), [
    ["voucher_200", 20000, 2000, false],
    ["voucher_5000", 200000, 40000, false],
  ]);
});

Deno.test("MESITA-5659: a buy carries the pay window of its moment on the lead (the locked call copies it to every follower); a save between two buys moves only the second", async () => {
  const fake = fakeAdmin({});
  // The admin's stored value at each buy, through the one reader.
  const before = moneyConfigFrom({ guest_pay_window_minutes: 10 }).guest_pay_window_minutes;
  const after = moneyConfigFrom({ guest_pay_window_minutes: 30 }).guest_pay_window_minutes;
  await openPurchaseRow(fake.admin, { ...BUY, followers: ["voucher_5000"], payWindowMinutes: before });
  await openPurchaseRow(fake.admin, { ...BUY, requestId: "00000000-0000-4000-8000-0000000e5659", followers: ["voucher_5000"], payWindowMinutes: after });
  assertEquals(fake.opens.map((o) => (o.p_lead as Record<string, unknown>).pay_window_minutes), [10, 30]);
  // One PaymentIntent, one clock: a follower names none of its own.
  for (const o of fake.opens) {
    assertEquals((o.p_followers as Array<Record<string, unknown>>).map((f) => "pay_window_minutes" in f), [false]);
  }
  // A caller that names no window sends none: the rows read ten minutes.
  await openPurchaseRow(fake.admin, { ...BUY, requestId: "00000000-0000-4000-8000-0000000f5659" });
  assertEquals("pay_window_minutes" in (fake.opens[2].p_lead as Record<string, unknown>), false);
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
    amount_cents: "20000",
    bonus_cents: "2000",
  });
  const many = voucherMetadata({ purchaseId: ROW, placeId: PLACE, consumerId: GUEST, voucher: "voucher_200", followers: ["voucher_200", "voucher_5000"] });
  assertEquals(many.purchase_id, ROW);
  assertEquals(many.amount_cents, "240000");
  assertEquals(many.bonus_cents, "44000");
  assertEquals(many.basket, "3");
  assertEquals(many.basket_items, "voucher_200x2,voucher_5000x1");
});

// MESITA-7238: five Bigs are one purchase of five units: one charge of five
// prices, five bonuses, and the room of all five.
Deno.test("a basket of five Bigs charges and credits five, and needs the room of five", () => {
  const units = basketUnits([{ voucher: "voucher_5000", qty: 5 }]);
  assertEquals(units, Array(5).fill("voucher_5000"));
  const meta = voucherMetadata({ purchaseId: ROW, placeId: PLACE, consumerId: GUEST, voucher: units[0], followers: units.slice(1) });
  assertEquals([meta.amount_cents, meta.bonus_cents, meta.basket, meta.basket_items], ["1000000", "200000", "5", "voucher_5000x5"]);
  const lines = catalogLines("mxn");
  const big = lines.voucher_5000.credit_cents;
  assertEquals(overCreditLimit(0, units, big * 5, "mxn"), false);
  assertEquals(overCreditLimit(0, units, big * 5 - 1, "mxn"), true);
  assertEquals(offerStock({ outstandingCents: 0, limitCents: big * 9 }, lines)!.voucher_5000, { state: "plenty", max_qty: 5 });
  assertEquals(offerStock({ outstandingCents: 0, limitCents: big * 3 }, lines)!.voucher_5000, { state: "plenty", max_qty: 3 });
});

// MESITA-6212, MESITA-6667: the list rows' chips never carry Welcome or Medium, like offerFrom.
Deno.test("list rows: guestSell drops Welcome and Medium, like offerFrom", () => {
  const sell = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;
  assertEquals(guestSell(sell), ["voucher_200", "voucher_5000"]);
  assertEquals(guestSell(sell), offerFrom(base).sell);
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

Deno.test("offer stock: plenty or sold out, never few; capped by the basket", () => {
  const lines = catalogLines("mxn");
  const big = lines.voucher_5000.credit_cents;
  const s = offerStock({ outstandingCents: 0, limitCents: big + 100 }, lines)!;
  // One left is still plenty: no invented scarcity (MESITA-5583).
  assertEquals(s.voucher_5000, { state: "plenty", max_qty: 1 });
  assertEquals(Object.values(s).some((e) => (e.state as string) === "few"), false);
  assertEquals(s.voucher_200?.state, "plenty");
  assertEquals(s.voucher_200?.max_qty, BASKET_MAX_QTY);
  // Credit used up: every voucher Sold out.
  const none = offerStock({ outstandingCents: big + 100, limitCents: big + 100 }, lines)!;
  assertEquals(none.voucher_200, { state: "sold_out", max_qty: 0 });
  // MESITA-5744: no live credit line (0, or null for no such place) has no
  // stock to count, never four Sold out; an unknown room says nothing either.
  assertEquals(offerStock({ outstandingCents: 0, limitCents: 0 }, lines), null);
  assertEquals(offerStock({ outstandingCents: 0, limitCents: null }, lines), null);
  assertEquals(offerStock(null, lines), null);
});

// MESITA-5583 (Genesis B4): the guest reads the place's credit in money.
Deno.test("place credit: available = limit − outstanding, never below zero; null when unknown", () => {
  assertEquals(placeCredit({ outstandingCents: 200_000, limitCents: 600_000 }), { available_cents: 400_000, limit_cents: 600_000 });
  assertEquals(placeCredit({ outstandingCents: 0, limitCents: 600_000 }), { available_cents: 600_000, limit_cents: 600_000 });
  // Over the limit (a limit lowered after the sales): nothing left, not a negative.
  assertEquals(placeCredit({ outstandingCents: 700_000, limitCents: 600_000 }), { available_cents: 0, limit_cents: 600_000 });
  // A net-negative ledger never answers more than the limit.
  assertEquals(placeCredit({ outstandingCents: -5_000, limitCents: 600_000 }), { available_cents: 600_000, limit_cents: 600_000 });
  // No limit issues nothing, as the buy door: 0 of 0.
  assertEquals(placeCredit({ outstandingCents: 5_000, limitCents: null }), { available_cents: 0, limit_cents: 0 });
  assertEquals(placeCredit(null), null);
});

Deno.test("place credit: the offer carries it from the same room as the stock and the buy door", () => {
  const big = catalogLines("mxn").voucher_5000.credit_cents;
  const room = { outstandingCents: 100_000, limitCents: 100_000 + big - 1 };
  const o = offerFrom({ ...base, room });
  assertEquals(o.place_credit, { available_cents: big - 1, limit_cents: 100_000 + big - 1 });
  // A voucher whose credit is above the available is Sold out, and the buy door refuses it.
  assertEquals(o.stock?.voucher_5000, { state: "sold_out", max_qty: 0 });
  assertEquals(overCreditLimit(room.outstandingCents, "voucher_5000", room.limitCents), true);
  assertEquals(o.stock?.voucher_200?.state, "plenty");
  // Exactly the available still sells.
  const exact = offerFrom({ ...base, room: { outstandingCents: 100_000, limitCents: 100_000 + big } });
  assertEquals([exact.place_credit?.available_cents, exact.stock?.voucher_5000], [big, { state: "plenty", max_qty: 1 }]);
  // A failed read: null, and the page still offers.
  const unknown = offerFrom({ ...base, room: null });
  assertEquals([unknown.place_credit, unknown.stock, unknown.vouchers_on_sale], [null, null, true]);
  assertEquals(offerFrom(base).place_credit, null);
  // No answer carries "few", whatever the room.
  for (const free of [1, 11_000, 16_000, 115_000, big, 10 * big]) {
    const s = offerFrom({ ...base, room: { outstandingCents: 0, limitCents: free } }).stock!;
    assertEquals(Object.values(s).every((e) => e.state === "plenty" || e.state === "sold_out"), true);
  }
});

Deno.test("MESITA-6725: a voucher's fee is 5% of its price whatever the place's line recorded", async () => {
  const fake = fakeAdmin({ feeBps: 1000 });
  const r = await openPurchaseRow(fake.admin, BUY);
  assertEquals(r.ok, true);
  const lead = fake.opens[0].p_lead as Record<string, unknown>;
  assertEquals([lead.amount_cents, lead.application_fee_cents], [200_00, 10_00]);
});

Deno.test("MESITA-5409: a place with no credit line (limit 0) cannot sell", async () => {
  const fake = fakeAdmin({ limit: 0 });
  const r = await openPurchaseRow(fake.admin, BUY);
  assertEquals(r.ok, false);
  assertEquals(fake.opens.length, 0);
});

// ── MESITA-5551: the prices are configuration ─────────────────────────────

/** The package row with Small at MX$150 (base 15000) and Big at ×50. */
const NEW_PRICES = { voucher_base_cents: { mxn: 15000, usd: 500, cad: 500 }, welcome_price_mult: 1, small_price_mult: 1, medium_price_mult: 10, big_price_mult: 50 };

Deno.test("MESITA-5551: the catalog prices from the stored table, and the bonus, the credit and the room follow it; no table is today's prices", () => {
  const prices = voucherPricesFrom(NEW_PRICES);
  const lines = catalogLines("mxn", { voucher_200: 1000, prices });
  assertEquals(lines.voucher_200, { ...lines.voucher_200, price_cents: 150_00, bonus_cents: 15_00, credit_cents: 165_00 });
  assertEquals(lines.voucher_5000.price_cents, 7_500_00);
  assertEquals(catalogLines(), CATALOG_LINES, "the default currency is pesos");
  assertEquals(catalogLines("mxn", { prices: voucherPricesFrom(null) }), CATALOG_LINES);
  assertEquals(CATALOG_LINES.voucher_200.price_cents, 200_00);
  // The Credits Limit counts the stored price's credit.
  assertEquals(overCreditLimit(LIMIT - 165_00, "voucher_200", LIMIT, "mxn", { voucher_200: 1000, prices }), false);
  assertEquals(overCreditLimit(LIMIT - 164_00, "voucher_200", LIMIT, "mxn", { voucher_200: 1000, prices }), true);
  // The offer a guest reads carries the stored prices.
  const offer = offerFrom({ settings: ALL_ON, account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null, voucherBonus: { prices } });
  assertEquals(offer.catalog.voucher_200.price_cents, 150_00);
});

Deno.test("MESITA-5551: a page opened at the old price is refused with price_changed and the new lines; the new price passes", () => {
  const old = catalogLines("mxn");
  const now = catalogLines("mxn", { prices: voucherPricesFrom(NEW_PRICES) });
  const seenOld = [{ voucher: "voucher_200" as const, qty: 2, expected: { price_cents: old.voucher_200.price_cents, credit_cents: old.voucher_200.credit_cents } }];
  assertEquals(priceChanged(seenOld, now), [{ voucher: "voucher_200", qty: 2, price_cents: 150_00, bonus_cents: 15_00, credit_cents: 165_00 }]);
  const seenNew = [{ voucher: "voucher_200" as const, qty: 2, expected: { price_cents: 150_00, credit_cents: 165_00 } }];
  assertEquals(priceChanged(seenNew, now), null);
});

Deno.test("MESITA-5551: a buy opens its rows at the stored price, with the bonus and the fee on that price", async () => {
  const fake = fakeAdmin({ prices: NEW_PRICES });
  const r = await openPurchaseRow(fake.admin, { ...BUY, followers: ["voucher_5000"] });
  assertEquals(r.ok, true);
  const lead = fake.opens[0].p_lead as Record<string, unknown>;
  assertEquals([lead.amount_cents, lead.bonus_cents, lead.application_fee_cents], [150_00, 15_00, 7_50]);
  const big = (fake.opens[0].p_followers as Record<string, unknown>[])[0];
  assertEquals([big.amount_cents, big.bonus_cents, big.application_fee_cents], [7_500_00, 1_500_00, 375_00]);
  // No stored row: today's prices.
  const plain = fakeAdmin({});
  await openPurchaseRow(plain.admin, BUY);
  assertEquals((plain.opens[0].p_lead as Record<string, unknown>).amount_cents, 200_00);
});

Deno.test("MESITA-5551, the race: a price saved between the offer the guest confirmed and the row's own read opens no row and answers price_changed", async () => {
  // The guest confirmed today's offer (MX$200); the save lands before the row is priced.
  const seen = catalogLines("mxn");
  const fake = fakeAdmin({ prices: NEW_PRICES });
  const r = await openPurchaseRow(fake.admin, { ...BUY, followers: ["voucher_200"], seen });
  assertEquals(r.ok === false && [r.status, r.code], [409, "price_changed"]);
  assertEquals(r.ok === false && r.detail, { lines: [{ voucher: "voucher_200", qty: 2, price_cents: 150_00, bonus_cents: 15_00, credit_cents: 165_00 }] });
  assertEquals(fake.opens.length, 0, "no row at a price the guest did not see");
  // Two buys at once across one save: each is priced by its own read, and
  // only the one whose read still equals what its guest saw opens a row.
  let reads = 0;
  const racing = fakeAdmin({ prices: () => (reads++ === 0 ? null : NEW_PRICES) });
  const [first, second] = await Promise.all([
    openPurchaseRow(racing.admin, { ...BUY, seen }),
    openPurchaseRow(racing.admin, { ...BUY, requestId: "00000000-0000-4000-8000-0000000e5551", seen }),
  ]);
  assertEquals([first.ok, second.ok === false && second.code], [true, "price_changed"]);
  assertEquals(racing.opens.length, 1);
  assertEquals((racing.opens[0].p_lead as Record<string, unknown>).amount_cents, 200_00);
  // The same prices at both reads: the buy goes through.
  const same = fakeAdmin({ prices: NEW_PRICES });
  const ok = await openPurchaseRow(same.admin, { ...BUY, seen: catalogLines("mxn", { prices: voucherPricesFrom(NEW_PRICES) }) });
  assertEquals(ok.ok, true);
});

Deno.test("MESITA-5551: a failed price read refuses the buy (never the code's price in place of a saved one); columns not there yet read today's prices", async () => {
  const down = fakeAdmin({ pricesError: { code: "57014", message: "timeout" } });
  await assertRejects(() => openPurchaseRow(down.admin, BUY), Error, "cashback_defaults prices");
  assertEquals(down.opens.length, 0);
  // This code live before its migration: 42703, undefined column.
  const early = fakeAdmin({ pricesError: { code: "42703", message: "column cashback_defaults.voucher_base_cents does not exist" } });
  assertEquals(await readVoucherPrices(early.admin), voucherPricesFrom(null));
  const r = await openPurchaseRow(early.admin, BUY);
  assertEquals(r.ok, true);
  assertEquals((early.opens[0].p_lead as Record<string, unknown>).amount_cents, 200_00);
});

Deno.test("MESITA-5551: a purchase's Stripe metadata and name carry the price its rows stored, not the catalog's", () => {
  const meta = voucherMetadata({ purchaseId: ROW, placeId: PLACE, consumerId: GUEST, voucher: "voucher_200", amountCents: 150_00, bonusCents: 15_00 });
  assertEquals([meta.amount_cents, meta.bonus_cents], ["15000", "1500"]);
  assertEquals(voucherName("voucher_200", "mxn", 150_00), voucherName("voucher_200", "mxn").replace("200", "150"));
});

// ── MESITA-6212: Welcome is gone for the MVP ───────────────────────────────

Deno.test("MESITA-6212 (money): Welcome is never sold, listed or previewed, and a basket naming it is refused not_available before any row", async () => {
  // The owner's stored switch is on; the guest still never sees it.
  const o = offerFrom(base);
  assertEquals(o.sell.includes("voucher_welcome"), false);
  assertEquals("voucher_welcome" in o.unavailable, false);
  assertEquals(o.preview_voucher === "voucher_welcome", false);
  assertEquals("welcome_missing" in o, false);
  assertEquals(guestSell(["voucher_welcome", "voucher_200"]), ["voucher_200"]);
  // Only Welcome switched on: nothing sells, the place reads off.
  const only = offerFrom({ ...base, settings: { ...ALL_ON, voucher_200: false, voucher_1000: false, voucher_5000: false } });
  assertEquals([only.sell, only.vouchers_on_sale, only.vouchers_paused, only.preview_voucher], [[], false, "off", null]);
  // The buy door: one honest code, alone or in a basket.
  assertEquals(buyRefusal(o, "voucher_welcome", ACCOUNT), { ok: false, status: 409, code: "not_available", error: "This place does not sell that voucher" });
  for (const [voucher, followers] of [["voucher_welcome", []], ["voucher_200", ["voucher_welcome"]]] as const) {
    const fake = fakeAdmin({});
    const r = await openPurchaseRow(fake.admin, { ...BUY, voucher, followers });
    assertEquals(r.ok === false && r.code, "not_available");
    assertEquals([fake.opens.length, fake.inserts.length], [0, 0]);
  }
});

// ── MESITA-6667: Medium is gone for the MVP ────────────────────────────────

Deno.test("MESITA-6667 (money): Medium is never sold, listed or previewed, and a basket naming it is refused not_available before any row", async () => {
  const o = offerFrom(base);
  assertEquals([o.sell.includes("voucher_1000"), "voucher_1000" in o.unavailable, o.preview_voucher === "voucher_1000"], [false, false, false]);
  assertEquals(o.stock === null || !("voucher_1000" in o.stock), true);
  assertEquals(buyRefusal(o, "voucher_1000", ACCOUNT), { ok: false, status: 409, code: "not_available", error: "This place does not sell that voucher" });
  for (const [voucher, followers] of [["voucher_1000", []], ["voucher_200", ["voucher_1000"]], ["voucher_5000", ["voucher_1000"]]] as const) {
    const fake = fakeAdmin({});
    const r = await openPurchaseRow(fake.admin, { ...BUY, voucher, followers });
    assertEquals(r.ok === false && r.code, "not_available");
    assertEquals([fake.opens.length, fake.inserts.length], [0, 0]);
  }
});

// ── MESITA-5744: no credit line reads "No offers", never Sold out ─────────

Deno.test("no credit line: Stripe charging, switches on, no approved line: off sale as no_line, no stock, no Sold out", () => {
  // place_credit_limit_info answers 0 for a place with no live line (each
  // line holds more than zero).
  const o = offerFrom({ ...base, room: { outstandingCents: 0, limitCents: 0 } });
  assertEquals([o.vouchers_on_sale, o.vouchers_paused, o.preview_voucher], [false, "no_line", null]);
  assertEquals(o.stock, null, "nothing reads Sold out");
  // 0 of 0: the clients draw no credit line for it (placeCreditWords).
  assertEquals(o.place_credit, { available_cents: 0, limit_cents: 0 });
  // A line ended after sales: guests still hold credit, the place has no
  // live line: still no_line, not Sold out.
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 50_000, limitCents: 0 } }).vouchers_paused, "no_line");
  // The place's own off reasons come first: Stripe, the switches, the pause.
  assertEquals(offerFrom({ ...base, account: null, room: { outstandingCents: 0, limitCents: 0 } }).vouchers_paused, "stripe");
  assertEquals(offerFrom({ ...base, paused: true, room: { outstandingCents: 0, limitCents: 0 } }).vouchers_paused, "paused");
  // Its stock is null whatever stops it, so no client reads four Sold out.
  assertEquals(offerFrom({ ...base, account: null, room: { outstandingCents: 0, limitCents: 0 } }).stock, null);
});

Deno.test("no credit line: the first line approved sells Small and Big at the next read; used up reads limit; unknown still sells", () => {
  const line = offerFrom({ ...base, room: { outstandingCents: 0, limitCents: 6_000_000 } });
  assertEquals([line.vouchers_on_sale, line.vouchers_paused], [true, null]);
  assertEquals(line.sell, ["voucher_200", "voucher_5000"]);
  assertEquals(Object.values(line.stock ?? {}).every((e) => e.state === "plenty"), true);
  const usedUp = offerFrom({ ...base, room: { outstandingCents: 6_000_000, limitCents: 6_000_000 } });
  assertEquals([usedUp.vouchers_on_sale, usedUp.vouchers_paused, usedUp.stock?.voucher_200?.state], [false, "limit", "sold_out"]);
  assertEquals(usedUp.place_credit, { available_cents: 0, limit_cents: 6_000_000 });
  // A failed read of the limit: unknown is never "no offers".
  const unknown = offerFrom({ ...base, room: null });
  assertEquals([unknown.vouchers_on_sale, unknown.vouchers_paused], [true, null]);
});

Deno.test("no credit line: a direct buy is refused with place_cap before the locked call, one or two at once", async () => {
  for (const limit of [0, null]) {
    const fake = fakeAdmin({ limit });
    const r = await openPurchaseRow(fake.admin, BUY);
    assertEquals(r.ok === false && r.code, "place_cap", `limit ${limit}`);
    assertEquals(fake.opens.length, 0, "wallet_open_purchase is never asked");
  }
  // Two buys at once, the same guest's basket and another request: both refused, no row.
  const fake = fakeAdmin({ limit: 0 });
  const [a, b] = await Promise.all([
    openPurchaseRow(fake.admin, BUY),
    openPurchaseRow(fake.admin, { ...BUY, requestId: "00000000-0000-4000-8000-0000000e5744", voucher: "voucher_200", followers: ["voucher_5000"] }),
  ]);
  assertEquals([a.ok === false && a.code, b.ok === false && b.code], ["place_cap", "place_cap"]);
  assertEquals([fake.opens.length, fake.inserts.length], [0, 0]);
});
