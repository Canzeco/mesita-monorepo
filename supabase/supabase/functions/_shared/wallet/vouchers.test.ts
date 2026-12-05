// MESITA-3303 — the money rules of selling a voucher: who can buy what, why
// not, and the `opening` row a buy writes (the Checkout went with MESITA-4065;
// the saved-card charge is voucher-card.test.ts).

import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MIN_CHARGE_CENTS, VOUCHER_CATALOG, voucherPricesFrom } from "./money.ts";
import { voucherFeeCents } from "./fee.ts";
import { readVoucherPrices } from "./cashback.ts";
import type { AccountRow, PaymentSettings } from "../business/payments.ts";
import { PREVIEW_ORDER, previewVoucher } from "./money-state.ts";
import { moneyConfigFrom } from "./money-config.ts";
import { readGuestBlocks, readOfferWelcome, readWelcomeBlocks, readWelcomeFacts, welcomeMissing, welcomePhoneHash, welcomeRequirementsError, type WelcomeRequirement } from "./vouchers.ts";

// MESITA-5783: welcomePhoneHash's key, as every Edge Function has it.
if (!Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "test-service-key-5783");
import { basketUnits, buyRefusal, guestReason, CATALOG_LINES, guestBlocksFrom, guestSell, offerFrom, openPurchaseRow, overCreditLimit, parseBasket, priceChanged, settledOverLimit, sameUnits, voucherMetadata, voucherName, catalogLines, vouchersLeft, offerStock, placeCredit, BASKET_MAX_QTY } from "./vouchers.ts";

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

Deno.test("every switched-on voucher sells, Welcome and Small together (MESITA-5336)", () => {
  const o = offerFrom(base);
  assertEquals(o.sell, ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]);
  assertEquals(o.unavailable, {});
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
  assertEquals("voucher_vip" in o.catalog, false);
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

Deno.test("VIP is deleted (MESITA-5455): an old client's buy reads voucher_retired; Welcome sells, one a basket (MESITA-5124)", () => {
  const vip = parseBasket({ voucher: "voucher_vip" });
  assertEquals(vip.ok ? null : vip.code, "voucher_retired");
  assertEquals(parseBasket({ voucher: "voucher_welcome" }), { ok: true, items: [{ voucher: "voucher_welcome", qty: 1, expected: null }] });
  // One Welcome a basket: it is once per guest per place.
  assertEquals(parseBasket({ items: [{ voucher: "voucher_welcome", qty: 2 }] }).ok, false);
});

Deno.test("Welcome is once per place; no other voucher has a guest gate (MESITA-5455)", () => {
  assertEquals(guestReason("voucher_welcome", { welcomeUsed: true }), "used");
  assertEquals(guestReason("voucher_200", { welcomeUsed: true }), null);
  assertEquals(guestReason("voucher_welcome", { welcomeUsed: false }), null);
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
  /** The package row's price columns (MESITA-5551); undefined = no row, the
   *  code's prices. A function is called at each read (a save in between). */
  prices?: Record<string, unknown> | (() => Record<string, unknown> | null);
  /** The price read's error (MESITA-5551). */
  pricesError?: { code: string; message: string };
  /** wallet_open_purchase's answer; undefined = ok with ROW. */
  open?: Record<string, unknown>;
  openError?: { code: string; message: string };
  /** The feature flag `welcome_rules` (MESITA-5746); undefined = off. */
  welcomeRules?: boolean;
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
          maybeSingle: () => Promise.resolve({ data: { feature_flags: opts.welcomeRules ? { welcome_rules: true } : {} }, error: null }),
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
  // MESITA-5848: the guest's open purchase of the same units under another request_id.
  assertEquals(
    await openPurchaseRow(fakeAdmin({ open: { ok: false, code: "duplicate", purchase_id: ROW, twin: true } }).admin, BUY),
    { ok: true, duplicate: true, twinId: ROW },
  );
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
  const onlySmall: PaymentSettings = { ...ALL_ON, pay_cards: false, voucher_welcome: false, voucher_1000: false, voucher_5000: false };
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
  // No live credit line is not Sold out (MESITA-5744): its own word.
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 0, limitCents: null } }).vouchers_paused, "no_line");
  assertEquals(offerFrom({ ...base, room: { outstandingCents: 0, limitCents: 0 } }).vouchers_paused, "no_line");
  // A failed room read keeps the page offering (the buy door re-checks).
  assertEquals(offerFrom({ ...base, room: null }).vouchers_on_sale, true);
});

Deno.test("the preview order is Welcome, Medium, Small, Big: the first on sale", () => {
  assertEquals(PREVIEW_ORDER, ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_5000"]);
  assertEquals(previewVoucher(["voucher_200", "voucher_1000", "voucher_5000"]), "voucher_1000");
  assertEquals(previewVoucher(["voucher_5000", "voucher_200"]), "voucher_200");
  assertEquals(previewVoucher(["voucher_5000"]), "voucher_5000");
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

Deno.test("parseBasket: the old voucher field is a basket of one; qty 1..5; one Welcome and Big (MESITA-5134); no key twice", () => {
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

Deno.test("MESITA-5659: a buy carries the pay window of its moment on the lead (the locked call copies it to every follower); a save between two buys moves only the second", async () => {
  const fake = fakeAdmin({});
  // The admin's stored value at each buy, through the one reader.
  const before = moneyConfigFrom({ guest_pay_window_minutes: 10 }).guest_pay_window_minutes;
  const after = moneyConfigFrom({ guest_pay_window_minutes: 30 }).guest_pay_window_minutes;
  await openPurchaseRow(fake.admin, { ...BUY, followers: ["voucher_1000"], payWindowMinutes: before });
  await openPurchaseRow(fake.admin, { ...BUY, requestId: "00000000-0000-4000-8000-0000000e5659", followers: ["voucher_1000"], payWindowMinutes: after });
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
Deno.test("list rows: guestSell drops Welcome used here, like offerFrom", () => {
  const sell = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"] as const;
  const blocks = guestBlocksFrom([
    { place_id: "a", voucher: "voucher_story" },
    { place_id: "e", voucher: "voucher_welcome" },
  ]);
  // a: a Story bought before MESITA-4642 blocks nothing; Small sells beside
  // an unbought Welcome (MESITA-5336).
  assertEquals(guestSell(sell, blocks.get("a")), [...sell]);
  // e: Welcome bought here.
  assertEquals(guestSell(sell, blocks.get("e")), ["voucher_200", "voucher_1000", "voucher_5000"]);
  // d: no purchase: nothing blocked, no entry.
  assertEquals(blocks.has("d"), false);
  assertEquals(guestSell(sell, blocks.get("d")), [...sell]);
  // Same answer as the place screen's offer for every place.
  for (const id of ["a", "d", "e"]) {
    const g = blocks.get(id);
    assertEquals(guestSell(sell, g), offerFrom({ ...base, welcomeUsed: g?.welcomeUsed ?? false }).sell);
  }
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
  assertEquals(none.voucher_1000, { state: "sold_out", max_qty: 0 });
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
  assertEquals(o.stock?.voucher_1000?.state, "plenty");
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

// ── MESITA-5551: the prices are configuration ─────────────────────────────

/** The package row with Small at MX$150 (base 15000) and Big at ×50. */
const NEW_PRICES = { voucher_base_cents: { mxn: 15000, usd: 500, cad: 500 }, welcome_price_mult: 1, small_price_mult: 1, medium_price_mult: 10, big_price_mult: 50 };

Deno.test("MESITA-5551: the catalog prices from the stored table, and the bonus, the credit and the room follow it; no table is today's prices", () => {
  const prices = voucherPricesFrom(NEW_PRICES);
  const lines = catalogLines("mxn", { voucher_200: 1000, prices });
  assertEquals(lines.voucher_200, { ...lines.voucher_200, price_cents: 150_00, bonus_cents: 15_00, credit_cents: 165_00 });
  assertEquals(lines.voucher_5000.price_cents, 7_500_00);
  assertEquals(catalogLines("mxn"), CATALOG_LINES);
  assertEquals(catalogLines("mxn", { prices: voucherPricesFrom(null) }), CATALOG_LINES);
  assertEquals(CATALOG_LINES.voucher_200.price_cents, 100_00);
  // The Credits Limit counts the stored price's credit.
  assertEquals(overCreditLimit(LIMIT - 165_00, "voucher_200", LIMIT, "mxn", { voucher_200: 1000, prices }), false);
  assertEquals(overCreditLimit(LIMIT - 164_00, "voucher_200", LIMIT, "mxn", { voucher_200: 1000, prices }), true);
  // The offer a guest reads carries the stored prices.
  const offer = offerFrom({ settings: ALL_ON, account: ACCOUNT, livemode: false, currency: "mxn", paused: false, balance: null, welcomeUsed: false, voucherBonus: { prices } });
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
  assertEquals([big.amount_cents, big.bonus_cents, big.application_fee_cents], [7_500_00, 3_750_00, 375_00]);
  // No stored row: today's prices.
  const plain = fakeAdmin({});
  await openPurchaseRow(plain.admin, BUY);
  assertEquals((plain.opens[0].p_lead as Record<string, unknown>).amount_cents, 100_00);
});

Deno.test("MESITA-5551, the race: a price saved between the offer the guest confirmed and the row's own read opens no row and answers price_changed", async () => {
  // The guest confirmed today's offer (MX$100); the save lands before the row is priced.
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
  assertEquals((racing.opens[0].p_lead as Record<string, unknown>).amount_cents, 100_00);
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
  assertEquals((early.opens[0].p_lead as Record<string, unknown>).amount_cents, 100_00);
});

Deno.test("MESITA-5551: a purchase's Stripe metadata and name carry the price its rows stored, not the catalog's", () => {
  const meta = voucherMetadata({ purchaseId: ROW, placeId: PLACE, consumerId: GUEST, voucher: "voucher_200", amountCents: 150_00, bonusCents: 15_00 });
  assertEquals([meta.amount_cents, meta.bonus_cents], ["15000", "1500"]);
  assertEquals(voucherName("voucher_200", "mxn", 150_00), voucherName("voucher_200", "mxn").replace("100", "150"));
});

// ── MESITA-5746 (Genesis C1): who can buy a Welcome voucher ───────────────

const PLACE_2 = "00000000-0000-4000-8000-0000000e3303";
const COMPLETE = { phone: "+528125680835", authPhone: "528125680835", instagramHandle: "ana", avatarUrl: "https://cdn.mesita.ai/a.jpg" };

/** The tables the Welcome rules read, as rows; every table touched is
 *  recorded, and nothing here can write (no insert, update or rpc). */
function welcomeAdmin(o: {
  rules: boolean;
  profile?: { phone?: string | null; instagram_handle?: string | null; avatar_url?: string | null };
  authPhone?: string | null;
  /** A row without consumer_id is the guest's own (MESITA-5783: another
   *  account's Welcome names its consumer_id and its welcome_phone_hash). */
  purchases?: Array<{ place_id: string; voucher: string; status: string; consumer_id?: string; welcome_phone_hash?: string | null }>;
  bills?: Array<{ place_id: string; status: string }>;
  failing?: string;
}) {
  const touched: string[] = [];
  /** Every `or` filter the reads sent (MESITA-5783). */
  const ors: string[] = [];
  const rowsOf = (table: string): Array<Record<string, unknown>> =>
    table === "wallet_purchases" ? o.purchases ?? [] : table === "pay_bills" ? o.bills ?? [] : [];
  const admin = {
    auth: {
      admin: {
        getUserById: (id: string) => {
          touched.push("auth.users");
          return Promise.resolve({ data: { user: { id, phone: o.authPhone === undefined ? COMPLETE.authPhone : o.authPhone } }, error: null });
        },
      },
    },
    from(table: string) {
      touched.push(table);
      let rows = rowsOf(table);
      const answer = () => o.failing === table ? { data: null, error: { message: "boom" } } : { data: rows, error: null };
      const chain = {
        select: () => chain,
        eq: (k: string, v: unknown) => {
          rows = rows.filter((r) => !(k in r) || r[k] === v);
          return chain;
        },
        in: (k: string, vs: unknown[]) => {
          rows = rows.filter((r) => vs.includes(r[k]));
          return chain;
        },
        // PostgREST's `or=(a.eq.x,b.eq.y)`; a row with no consumer_id is the guest's own.
        or: (expr: string) => {
          ors.push(expr);
          const clauses = expr.split(",").map((c) => {
            const [k, _op, ...v] = c.split(".");
            return [k, v.join(".")] as const;
          });
          rows = rows.filter((r) => clauses.some(([k, v]) => (k in r ? r[k] === v : k === "consumer_id")));
          return chain;
        },
        not: (k: string, _op: string, list: string) => {
          const out = list.replace(/[()]/g, "").split(",");
          rows = rows.filter((r) => !out.includes(String(r[k])));
          return chain;
        },
        limit: () => chain,
        maybeSingle: () => {
          if (o.failing === table) return Promise.resolve({ data: null, error: { message: "boom" } });
          if (table === "app_config") return Promise.resolve({ data: { feature_flags: o.rules ? { welcome_rules: true } : {} }, error: null });
          if (table === "consumers") {
            // The door's shape: the handle is consumer_instagram's (MESITA-5507); no handle = no row.
            const { instagram_handle, ...rest } = o.profile ?? { phone: COMPLETE.phone, instagram_handle: "ana", avatar_url: COMPLETE.avatarUrl };
            return Promise.resolve({ data: { ...rest, consumer_instagram: instagram_handle ? { instagram_handle } : null }, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
  return { admin, touched, ors };
}

/** The offer and the buy door for one guest under the Welcome rules. */
const ruled = (missing: readonly WelcomeRequirement[], welcomeUsed = false) => offerFrom({ ...base, welcomeUsed, welcomeMissing: missing });

Deno.test("MESITA-5746: the three account requirements, each one and all three; a typed phone that is not the Auth account's is not verified", () => {
  assertEquals(welcomeMissing(COMPLETE), []);
  assertEquals(welcomeMissing({ ...COMPLETE, authPhone: "" }), ["phone"]);
  assertEquals(welcomeMissing({ ...COMPLETE, authPhone: "528199999999" }), ["phone"]);
  assertEquals(welcomeMissing({ ...COMPLETE, phone: null }), ["phone"]);
  assertEquals(welcomeMissing({ ...COMPLETE, instagramHandle: null }), ["instagram"]);
  assertEquals(welcomeMissing({ ...COMPLETE, instagramHandle: "  " }), ["instagram"]);
  assertEquals(welcomeMissing({ ...COMPLETE, avatarUrl: null }), ["photo"]);
  assertEquals(welcomeMissing({ phone: null, authPhone: null, instagramHandle: "", avatarUrl: undefined }), ["phone", "instagram", "photo"]);
});

for (const missing of [["phone"], ["instagram"], ["photo"], ["phone", "instagram", "photo"]] as WelcomeRequirement[][]) {
  Deno.test(`MESITA-5746: a guest missing ${missing.join(", ")} is refused Welcome at the buy door, and the offer lists exactly that`, () => {
    const o = ruled(missing);
    assertEquals(o.welcome_missing, missing);
    assertEquals(o.unavailable.voucher_welcome, "requirements_missing");
    assertEquals(o.sell, ["voucher_200", "voucher_1000", "voucher_5000"]);
    const refusal = buyRefusal(o, "voucher_welcome", ACCOUNT);
    assertEquals(refusal?.ok === false && [refusal.status, refusal.code, refusal.detail], [409, "requirements_missing", { missing }]);
    assertEquals(refusal?.error, welcomeRequirementsError(missing));
    // The other vouchers have no such gate.
    assertEquals(buyRefusal(o, "voucher_200", ACCOUNT), null);
    // The list rows drop it by the same rule.
    assertEquals(guestSell(["voucher_welcome", "voucher_200"], { welcomeUsed: false, welcomeMissing: missing }), ["voucher_200"]);
  });
}

Deno.test("MESITA-5746: the buy door's sentence names what is missing; a complete first-timer buys Welcome", () => {
  assertEquals(welcomeRequirementsError(["photo"]), "Welcome needs a profile photo");
  assertEquals(welcomeRequirementsError(["phone", "photo"]), "Welcome needs a verified phone number and a profile photo");
  assertEquals(welcomeRequirementsError(["phone", "instagram", "photo"]), "Welcome needs a verified phone number, an Instagram handle and a profile photo");
  const o = ruled([]);
  assertEquals(o.welcome_missing, []);
  assertEquals(o.sell.includes("voucher_welcome"), true);
  assertEquals(buyRefusal(o, "voucher_welcome", ACCOUNT), null);
});

Deno.test("MESITA-5746: no longer a first-timer reads used (welcome_used), whatever the account lacks", () => {
  const o = ruled(["photo"], true);
  assertEquals(o.unavailable.voucher_welcome, "used");
  assertEquals(buyRefusal(o, "voucher_welcome", ACCOUNT)?.code, "welcome_used");
  assertEquals(guestReason("voucher_welcome", { welcomeUsed: true, welcomeMissing: ["photo"] }), "used");
  assertEquals(guestReason("voucher_200", { welcomeUsed: true, welcomeMissing: ["photo"] }), null);
});

Deno.test("MESITA-5746: a guest who bought Small or paid a bill at a place is refused Welcome there and still offered it at another place", async () => {
  for (
    const facts of [
      { purchases: [{ place_id: PLACE, voucher: "voucher_200", status: "paid" }] },
      { purchases: [{ place_id: PLACE, voucher: "voucher_200", status: "open" }] },
      { purchases: [{ place_id: PLACE, voucher: "voucher_1000", status: "refunded" }] },
      { bills: [{ place_id: PLACE, status: "paid" }] },
    ]
  ) {
    const blocks = await readWelcomeBlocks(welcomeAdmin({ rules: true, ...facts }).admin, GUEST, [PLACE, PLACE_2]);
    const here = offerFrom({ ...base, ...blocks!.get(PLACE)! });
    assertEquals(here.unavailable.voucher_welcome, "used", JSON.stringify(facts));
    assertEquals(buyRefusal(here, "voucher_welcome", ACCOUNT)?.code, "welcome_used");
    const there = offerFrom({ ...base, ...blocks!.get(PLACE_2)! });
    assertEquals(there.sell.includes("voucher_welcome"), true, JSON.stringify(facts));
    assertEquals(buyRefusal(there, "voucher_welcome", ACCOUNT), null);
  }
  // A purchase that failed or expired, and a bill that was not paid, are not a first time spent.
  const never = await readWelcomeBlocks(
    welcomeAdmin({
      rules: true,
      purchases: [{ place_id: PLACE, voucher: "voucher_200", status: "failed" }, { place_id: PLACE, voucher: "voucher_welcome", status: "expired" }],
      bills: [{ place_id: PLACE, status: "cancelled" }, { place_id: PLACE, status: "expired" }],
    }).admin,
    GUEST,
    [PLACE],
  );
  assertEquals(never!.get(PLACE), { welcomeUsed: false, welcomeMissing: [] });
});

Deno.test("MESITA-5746: a guest with gifted credit at a place and no purchase there can buy that place's Welcome", async () => {
  // The gift is in wallet_gifts and the ledger, neither of which the rule reads.
  const fake = welcomeAdmin({ rules: true });
  const blocks = await readWelcomeBlocks(fake.admin, GUEST, [PLACE]);
  assertEquals(blocks!.get(PLACE), { welcomeUsed: false, welcomeMissing: [] });
  assertEquals(fake.touched.includes("wallet_gifts") || fake.touched.includes("wallet_entries"), false);
  const gifted = { available_cents: 5000, pending_cents: 0, held_cents: 0, spendable_cents: 5000, next_ready_at: null };
  const o = offerFrom({ ...base, balance: gifted, ...blocks!.get(PLACE)! });
  assertEquals(o.sell.includes("voucher_welcome"), true);
  assertEquals(buyRefusal(o, "voucher_welcome", ACCOUNT), null);
});

Deno.test("MESITA-5746: removing the photo after one Welcome blocks the next Welcome at another place and changes no balance", async () => {
  const fake = welcomeAdmin({
    rules: true,
    profile: { phone: COMPLETE.phone, instagram_handle: "ana", avatar_url: null },
    authPhone: COMPLETE.authPhone,
    purchases: [{ place_id: PLACE, voucher: "voucher_welcome", status: "paid" }],
  });
  const blocks = await readWelcomeBlocks(fake.admin, GUEST, [PLACE, PLACE_2]);
  assertEquals(blocks!.get(PLACE), { welcomeUsed: true, welcomeMissing: ["photo"] });
  assertEquals(blocks!.get(PLACE_2), { welcomeUsed: false, welcomeMissing: ["photo"] });
  const held = { available_cents: 15000, pending_cents: 0, held_cents: 0, spendable_cents: 15000, next_ready_at: null };
  const next = offerFrom({ ...base, balance: held, ...blocks!.get(PLACE_2)! });
  assertEquals(buyRefusal(next, "voucher_welcome", ACCOUNT)?.detail, { missing: ["photo"] });
  // The credit already bought stays: the offer carries the balance as it was
  // read, and the rule only reads (the fake has no write and no rpc at all).
  assertEquals(next.balance, held);
  assertEquals([...new Set(fake.touched)].sort(), ["app_config", "auth.users", "consumers", "pay_bills", "wallet_purchases"]);
});

Deno.test("MESITA-5746: the list rows read the same four facts; a read that fails keeps the place-level offers", async () => {
  const fake = welcomeAdmin({ rules: true, authPhone: "", bills: [{ place_id: PLACE, status: "paid" }] });
  const blocks = await readGuestBlocks(fake.admin, GUEST, [PLACE, PLACE_2, PLACE]);
  assertEquals(blocks!.get(PLACE), { welcomeUsed: true, welcomeMissing: ["phone"] });
  assertEquals(blocks!.get(PLACE_2), { welcomeUsed: false, welcomeMissing: ["phone"] });
  assertEquals(guestSell(["voucher_welcome", "voucher_200"], blocks!.get(PLACE_2)), ["voucher_200"]);
  assertEquals(await readGuestBlocks(welcomeAdmin({ rules: true, failing: "pay_bills" }).admin, GUEST, [PLACE]), null);
  await assertRejects(() => readWelcomeBlocks(welcomeAdmin({ rules: true, failing: "consumers" }).admin, GUEST, [PLACE]), Error, "consumers");
});

// ── MESITA-5875: under the Welcome rules a failed read hides Welcome only ──

Deno.test("MESITA-5875: with the rules on and the consumers read failing, the offer keeps Small, Medium and Big on sale and Welcome reads paused", async () => {
  for (const failing of ["consumers", "pay_bills", "wallet_purchases"]) {
    const welcome = await readOfferWelcome(welcomeAdmin({ rules: true, failing }).admin, GUEST, PLACE);
    assertEquals(welcome, { welcomeUsed: false, welcomeUnread: true }, failing);
    const o = offerFrom({ ...base, ...welcome });
    assertEquals(o.sell, ["voucher_200", "voucher_1000", "voucher_5000"], failing);
    assertEquals(o.unavailable, { voucher_welcome: "paused" }, failing);
    // The page still offers credits; only Welcome waits.
    assertEquals(o.vouchers_on_sale, true, failing);
    // The buy door refuses Welcome on the same answer, and sells the rest.
    assertEquals(buyRefusal(o, "voucher_welcome", ACCOUNT)?.code, "paused");
    assertEquals(buyRefusal(o, "voucher_200", ACCOUNT), null);
  }
});

Deno.test("MESITA-5875: with the rules on readWelcomeUsed is never run: one purchase read, the four facts' own", async () => {
  const fake = welcomeAdmin({ rules: true, purchases: [{ place_id: PLACE, voucher: "voucher_welcome", status: "paid" }] });
  const welcome = await readOfferWelcome(fake.admin, GUEST, PLACE);
  assertEquals(welcome, { welcomeUsed: true, welcomeMissing: [] });
  assertEquals(fake.touched.filter((t) => t === "wallet_purchases").length, 1);
  assertEquals([...new Set(fake.touched)].sort(), ["app_config", "auth.users", "consumers", "pay_bills", "wallet_purchases"]);
});

Deno.test("MESITA-5875: with the rules off the offer reads the Welcome purchase alone, as before, and a failed read still throws", async () => {
  const fake = welcomeAdmin({
    rules: false,
    profile: { phone: null, instagram_handle: null, avatar_url: null },
    purchases: [{ place_id: PLACE, voucher: "voucher_welcome", status: "paid" }],
    bills: [{ place_id: PLACE, status: "paid" }],
  });
  assertEquals(await readOfferWelcome(fake.admin, GUEST, PLACE), { welcomeUsed: true });
  assertEquals(fake.touched, ["app_config", "wallet_purchases"]);
  assertEquals(await readOfferWelcome(welcomeAdmin({ rules: false }).admin, GUEST, PLACE), { welcomeUsed: false });
  await assertRejects(() => readOfferWelcome(welcomeAdmin({ rules: false, failing: "wallet_purchases" }).admin, GUEST, PLACE), Error, "wallet_purchases");
  // An anonymous guest reads nothing.
  const anon = welcomeAdmin({ rules: true });
  assertEquals(await readOfferWelcome(anon.admin, null, PLACE), { welcomeUsed: false });
  assertEquals(anon.touched, []);
});

Deno.test("source: voucherOffer reads Welcome through readOfferWelcome alone", async () => {
  const text = await Deno.readTextFile(new URL("./vouchers.ts", import.meta.url));
  const start = text.indexOf("export async function voucherOffer(");
  const body = text.slice(start, text.indexOf("\n}\n", start));
  assertEquals(body.includes("readOfferWelcome(admin, consumerId, place.id)"), true);
  for (const word of ["readWelcomeUsed(", "readWelcomeBlocks("]) assertEquals(body.includes(word), false, `voucherOffer must not call ${word}`);
});

Deno.test("MESITA-5746: with the flag off every answer is the one from before: no account read, no bill read, the same offer bytes, the same locked call", async () => {
  // The guest lacks all three, bought Small and paid a bill here: none of it is read.
  const fake = welcomeAdmin({
    rules: false,
    profile: { phone: null, instagram_handle: null, avatar_url: null },
    purchases: [{ place_id: PLACE, voucher: "voucher_200", status: "paid" }, { place_id: PLACE_2, voucher: "voucher_welcome", status: "paid" }],
    bills: [{ place_id: PLACE, status: "paid" }],
  });
  assertEquals(await readWelcomeBlocks(fake.admin, GUEST, [PLACE, PLACE_2]), null);
  assertEquals(fake.touched, ["app_config"]);
  // The list rows: only a live Welcome purchase spends Welcome, as before.
  const blocks = await readGuestBlocks(fake.admin, GUEST, [PLACE, PLACE_2]);
  assertEquals(blocks, new Map([[PLACE_2, { welcomeUsed: true }]]));
  assertEquals(fake.touched.includes("consumers") || fake.touched.includes("pay_bills") || fake.touched.includes("auth.users"), false);
  // The offer: no new key, the same bytes with and without the new input left unset.
  const before = offerFrom(base);
  assertEquals("welcome_missing" in before, false);
  assertEquals(JSON.stringify(offerFrom({ ...base, welcomeMissing: undefined })), JSON.stringify(before));
  assertEquals(before.sell.includes("voucher_welcome"), true);
  assertEquals(buyRefusal(offerFrom({ ...base, welcomeUsed: true }), "voucher_welcome", ACCOUNT), {
    ok: false,
    status: 409,
    code: "welcome_used",
    error: "You already had your Welcome voucher here",
  });
  // The locked call: no welcome_rules key on a Welcome buy, and a basket
  // without Welcome never asks for the flag.
  const off = fakeAdmin({});
  await openPurchaseRow(off.admin, { ...BUY, voucher: "voucher_welcome" });
  assertEquals("welcome_rules" in (off.opens[0].p_lead as Record<string, unknown>), false);
  const small = fakeAdmin({ welcomeRules: true });
  await openPurchaseRow(small.admin, BUY);
  assertEquals("welcome_rules" in (small.opens[0].p_lead as Record<string, unknown>), false);
});

Deno.test("MESITA-5746: with the flag on a Welcome buy asks the locked call for the first-timer check, lead or follower basket alike; its welcome_used refuses", async () => {
  const on = fakeAdmin({ welcomeRules: true });
  await openPurchaseRow(on.admin, { ...BUY, voucher: "voucher_welcome", followers: ["voucher_200"] });
  assertEquals((on.opens[0].p_lead as Record<string, unknown>).welcome_rules, true);
  const raced = await openPurchaseRow(fakeAdmin({ welcomeRules: true, open: { ok: false, code: "welcome_used" } }).admin, { ...BUY, voucher: "voucher_welcome" });
  assertEquals(raced.ok === false && [raced.status, raced.code], [409, "welcome_used"]);
});

// ── MESITA-5783: one Welcome per verified phone number per place ───────────

const ACCOUNT_A = "00000000-0000-4000-8000-0000000a5783";

Deno.test("MESITA-5783: the phone hash is 64 hex of the E.164 number, keyed; never the number; one number in any spelling is one hash", async () => {
  const h = await welcomePhoneHash("528125680835", "k1");
  assertEquals(/^[0-9a-f]{64}$/.test(h), true);
  assertEquals(await welcomePhoneHash("+52 81 2568 0835", "k1"), h);
  assertEquals(await welcomePhoneHash("+52 (81) 2568-0835", "k1"), h);
  assertEquals(h === (await welcomePhoneHash("528199999999", "k1")), false, "another number, another hash");
  assertEquals(h === (await welcomePhoneHash("528125680835", "k2")), false, "another key, another hash");
  assertEquals(h.includes("8125680835"), false);
  // The default key is the server's service key.
  assertEquals(await welcomePhoneHash("528125680835"), await welcomePhoneHash("528125680835", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!));
  await assertRejects(() => welcomePhoneHash("528125680835", ""), Error, "service key");
  await assertRejects(() => welcomePhoneHash("", "k1"), Error, "not a phone number");
  await assertRejects(() => welcomePhoneHash(null, "k1"), Error, "not a phone number");
});

Deno.test("MESITA-5783: the account facts carry the verified phone's hash; an unverified phone carries none", async () => {
  const verified = await readWelcomeFacts(welcomeAdmin({ rules: true }).admin, GUEST);
  assertEquals(verified, { missing: [], phoneHash: await welcomePhoneHash(COMPLETE.authPhone) });
  // A typed number the Auth account does not hold: not verified, no hash.
  assertEquals(await readWelcomeFacts(welcomeAdmin({ rules: true, authPhone: "528199999999" }).admin, GUEST), { missing: ["phone"], phoneHash: null });
  assertEquals(await readWelcomeFacts(welcomeAdmin({ rules: true, authPhone: null }).admin, GUEST), { missing: ["phone"], phoneHash: null });
});

Deno.test("MESITA-5783 (money): A buys Welcome at a place and removes the phone; B verifies the same number: B is refused Welcome there and offered it at another place", async () => {
  const hash = await welcomePhoneHash(COMPLETE.authPhone);
  // A's Welcome, bought while the number was A's; B (GUEST) never bought anywhere.
  const fake = welcomeAdmin({
    rules: true,
    purchases: [{ consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status: "paid", welcome_phone_hash: hash }],
  });
  const blocks = await readWelcomeBlocks(fake.admin, GUEST, [PLACE, PLACE_2]);
  assertEquals(blocks!.get(PLACE), { welcomeUsed: true, welcomeMissing: [] });
  assertEquals(blocks!.get(PLACE_2), { welcomeUsed: false, welcomeMissing: [] });
  // One purchase read: the guest's own rows or this phone's Welcomes.
  assertEquals(fake.ors, [`consumer_id.eq.${GUEST},welcome_phone_hash.eq.${hash}`]);
  assertEquals(fake.touched.filter((t) => t === "wallet_purchases").length, 1);
  const here = offerFrom({ ...base, ...blocks!.get(PLACE)! });
  assertEquals(here.unavailable.voucher_welcome, "used");
  assertEquals(buyRefusal(here, "voucher_welcome", ACCOUNT), { ok: false, status: 409, code: "welcome_used", error: "You already had your Welcome voucher here" });
  const there = offerFrom({ ...base, ...blocks!.get(PLACE_2)! });
  assertEquals(there.sell.includes("voucher_welcome"), true);
  assertEquals(buyRefusal(there, "voucher_welcome", ACCOUNT), null);
  // The place screen and the list rows read the same.
  assertEquals(await readOfferWelcome(welcomeAdmin({ rules: true, purchases: [{ consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status: "open", welcome_phone_hash: hash }] }).admin, GUEST, PLACE), { welcomeUsed: true, welcomeMissing: [] });
  const list = await readGuestBlocks(welcomeAdmin({ rules: true, purchases: [{ consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status: "paid", welcome_phone_hash: hash }] }).admin, GUEST, [PLACE, PLACE_2]);
  assertEquals(guestSell(["voucher_welcome", "voucher_200"], list!.get(PLACE)), ["voucher_200"]);
  assertEquals(guestSell(["voucher_welcome", "voucher_200"], list!.get(PLACE_2)), ["voucher_welcome", "voucher_200"]);
  // The buy door: the locked call is asked with B's phone hash, and its welcome_used refuses.
  const buy = fakeAdmin({ welcomeRules: true, open: { ok: false, code: "welcome_used" } });
  const refused = await openPurchaseRow(buy.admin, { ...BUY, voucher: "voucher_welcome" });
  assertEquals(refused.ok === false && [refused.status, refused.code], [409, "welcome_used"]);
  assertEquals((buy.opens[0].p_lead as Record<string, unknown>).welcome_phone_hash, hash);
});

Deno.test("MESITA-5783: an expired or failed Welcome on the phone frees it; another account's other vouchers, or another phone's Welcome, never count", async () => {
  const hash = await welcomePhoneHash(COMPLETE.authPhone);
  const other = await welcomePhoneHash("528199999999");
  for (const status of ["expired", "failed"]) {
    const blocks = await readWelcomeBlocks(
      welcomeAdmin({ rules: true, purchases: [{ consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status, welcome_phone_hash: hash }] }).admin,
      GUEST,
      [PLACE],
    );
    assertEquals(blocks!.get(PLACE), { welcomeUsed: false, welcomeMissing: [] }, status);
  }
  const blocks = await readWelcomeBlocks(
    welcomeAdmin({
      rules: true,
      purchases: [
        { consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_200", status: "paid", welcome_phone_hash: null },
        { consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status: "paid", welcome_phone_hash: other },
        // A Welcome from before MESITA-5783: no hash, so it is A's alone.
        { consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status: "paid", welcome_phone_hash: null },
      ],
    }).admin,
    GUEST,
    [PLACE],
  );
  assertEquals(blocks!.get(PLACE), { welcomeUsed: false, welcomeMissing: [] });
});

Deno.test("MESITA-5783: a guest whose phone is not verified reads no phone's Welcomes (no hash, the guest's own rows only)", async () => {
  const fake = welcomeAdmin({
    rules: true,
    authPhone: "",
    purchases: [{ consumer_id: ACCOUNT_A, place_id: PLACE, voucher: "voucher_welcome", status: "paid", welcome_phone_hash: await welcomePhoneHash(COMPLETE.authPhone) }],
  });
  const blocks = await readWelcomeBlocks(fake.admin, GUEST, [PLACE]);
  assertEquals(blocks!.get(PLACE), { welcomeUsed: false, welcomeMissing: ["phone"] });
  assertEquals(fake.ors, []);
});

Deno.test("MESITA-5783: the buy stores the hash of the phone at that moment on the Welcome lead, never the number; no other basket and no flag-off buy carries one", async () => {
  const hash = await welcomePhoneHash("528125680835");
  const on = fakeAdmin({ welcomeRules: true });
  assertEquals(await openPurchaseRow(on.admin, { ...BUY, voucher: "voucher_welcome", followers: ["voucher_200"] }), { ok: true, duplicate: false, purchaseId: ROW });
  const lead = on.opens[0].p_lead as Record<string, unknown>;
  assertEquals([lead.welcome_rules, lead.welcome_phone_hash], [true, hash]);
  const sent = JSON.stringify(on.opens[0]);
  for (const digits of ["8125680835", "2568"]) assertEquals(sent.includes(digits), false, `the call carries no phone digits (${digits})`);
  // The phone of this moment: a number changed since the offer gives its own hash.
  const moved = fakeAdmin({ welcomeRules: true, authPhone: "528199999999" });
  const r = await openPurchaseRow(moved.admin, { ...BUY, voucher: "voucher_welcome" });
  // The profile still holds the old number, so the new one is not verified: refused, nothing opened.
  assertEquals(r.ok === false && [r.status, r.code, r.detail], [409, "requirements_missing", { missing: ["phone"] }]);
  assertEquals(moved.opens.length, 0);
  // Small alone, under the rules: no account read, no hash.
  const small = fakeAdmin({ welcomeRules: true });
  await openPurchaseRow(small.admin, BUY);
  assertEquals("welcome_phone_hash" in (small.opens[0].p_lead as Record<string, unknown>), false);
  // Welcome with the flag off: no hash.
  const off = fakeAdmin({});
  await openPurchaseRow(off.admin, { ...BUY, voucher: "voucher_welcome" });
  assertEquals("welcome_phone_hash" in (off.opens[0].p_lead as Record<string, unknown>), false);
});

Deno.test("MESITA-5783: no log line in the voucher buy names a phone", async () => {
  for (const file of ["./vouchers.ts", "./voucher-buy.ts", "./voucher-card.ts"]) {
    const text = await Deno.readTextFile(new URL(file, import.meta.url));
    for (const line of text.split("\n").filter((l) => l.includes("console."))) {
      assertEquals(/phone/i.test(line), false, `${file}: ${line.trim()}`);
    }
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

Deno.test("no credit line: the first line approved sells the four at the next read; used up reads limit; unknown still sells", () => {
  const line = offerFrom({ ...base, room: { outstandingCents: 0, limitCents: 6_000_000 } });
  assertEquals([line.vouchers_on_sale, line.vouchers_paused], [true, null]);
  assertEquals(line.sell, ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"]);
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
    openPurchaseRow(fake.admin, { ...BUY, requestId: "00000000-0000-4000-8000-0000000e5744", voucher: "voucher_welcome", followers: ["voucher_1000"] }),
  ]);
  assertEquals([a.ok === false && a.code, b.ok === false && b.code], ["place_cap", "place_cap"]);
  assertEquals([fake.opens.length, fake.inserts.length], [0, 0]);
});
