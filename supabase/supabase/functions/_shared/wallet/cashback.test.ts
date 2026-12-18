// MESITA-4698: what a bill earns is guest money; pin the arithmetic the SQL
// trigger mirrors (pay_bill_pay) and the owner's allowed inputs.
// One line since MESITA-5124: every bill earns the one Cashback rate
// (returning_bps); Welcome is a voucher.
import { assertEquals } from "jsr:@std/assert@1";
import { CASHBACK_CAP_CENTS, CASHBACK_DEFAULTS, cashbackCents, cashbackLine, packageRuleBroken, readCashbackRates, readCashbackRatesMany } from "./cashback.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

Deno.test("cashback: one line — every bill is Returning; Welcome earns nothing new (MESITA-5124)", () => {
  assertEquals(cashbackLine(), "returning");
    const rates = { ...CASHBACK_DEFAULTS, returning_bps: 500 };
  assertEquals(cashbackCents(rates, "returning", 10000), 500);
  assertEquals(cashbackCents(rates, "welcome", 10000), 0);
});

const PKG = { returning_bps: 500, welcome_bonus_bps: 5000, small_bonus_bps: 1000, medium_bonus_bps: 2000, big_bonus_bps: 2000 };

Deno.test("the package's fallback is the seed: cashback 5%, Welcome 50, Small 10, Medium 20, Big 20 (MESITA-5134, MESITA-6667)", () => {
  const { returning_bps, welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps } = CASHBACK_DEFAULTS;
  assertEquals({ returning_bps, welcome_bonus_bps, small_bonus_bps, medium_bonus_bps, big_bonus_bps }, PKG);
  assertEquals(packageRuleBroken(PKG), null);
});

Deno.test("the package's ceilings and ladder name the broken rule (MESITA-5134)", () => {
  const cases: Array<[Record<string, number>, string]> = [
    [{ returning_bps: 0 }, "Cashback must be between 1% and 10%."],
    [{ returning_bps: 1100 }, "Cashback must be between 1% and 10%."],
    [{ big_bonus_bps: 5100 }, "Big's bonus must be between 0% and 50%."],
    [{ welcome_bonus_bps: -1 }, "Welcome's bonus must be between 0% and 50%."],
    [{ welcome_bonus_bps: 500 }, "Welcome's bonus must be at least Small's (10%)."],
    [{ medium_bonus_bps: 900 }, "Medium's bonus must be at least Small's (10%)."],
    [{ big_bonus_bps: 1400 }, "Big's bonus must be at least Medium's (20%)."],
    [{ small_bonus_bps: 1250 }, "Small's bonus must be a whole number of basis points."],
  ];
  for (const [patch, error] of cases) {
    if (patch.small_bonus_bps === 1250) patch.small_bonus_bps = 1250.5;
    assertEquals(packageRuleBroken({ ...PKG, ...patch }), error, JSON.stringify(patch));
  }
  // At the edges: cashback 1% and 10%; every bonus at +50%. MESITA-6354: cashback no longer has to sit below Small's bonus.
  assertEquals(packageRuleBroken({ ...PKG, returning_bps: 1000 }), null);
  assertEquals(packageRuleBroken({ ...PKG, returning_bps: 100 }), null);
  assertEquals(packageRuleBroken({ ...PKG, returning_bps: 999 }), null);
  assertEquals(packageRuleBroken({ returning_bps: 1000, welcome_bonus_bps: 5000, small_bonus_bps: 5000, medium_bonus_bps: 5000, big_bonus_bps: 5000 }), null);
});

Deno.test("cashback: rate on the part, rounded down, capped", () => {
  // MX$500 at Returning 5% = MX$25.
  assertEquals(cashbackCents(CASHBACK_DEFAULTS, "returning", 50000), 2500);
  // MX$333.33 at 5% rounds down.
  assertEquals(cashbackCents(CASHBACK_DEFAULTS, "returning", 33333), 1666);
  // No MX$200 ceiling (MESITA-4728): MX$5,000 at 10% is MX$500.
  assertEquals(cashbackCents({ ...CASHBACK_DEFAULTS, returning_bps: 1000 }, "returning", 500000), 50000);
  // Off earns nothing; nothing outside earns nothing.
  assertEquals(cashbackCents({ ...CASHBACK_DEFAULTS, returning_bps: 0 }, "returning", 50000), 0);
  assertEquals(cashbackCents(CASHBACK_DEFAULTS, "returning", 0), 0);
});

// MESITA-5134: every reader reads the defaults row for every place, never a
// place's own (parked) columns.
Deno.test("readers: every place reads the package row; place_cashback_settings is never read", async () => {
  const tables: string[] = [];
  const row = { ...CASHBACK_DEFAULTS, big_bonus_bps: 4000 };
  const admin = {
    from: (table: string) => {
      tables.push(table);
      const chain = { select: () => chain, eq: () => chain, in: () => chain, maybeSingle: () => Promise.resolve({ data: row, error: null }) };
      return chain;
    },
  } as unknown as SupabaseClient;
  assertEquals((await readCashbackRates(admin, "a")).big_bonus_bps, 4000);
  const many = await readCashbackRatesMany(admin, ["a", "b"]);
  assertEquals([many.get("a")?.big_bonus_bps, many.get("b")?.big_bonus_bps], [4000, 4000]);
  assertEquals([...new Set(tables)], ["cashback_defaults"]);
});

Deno.test("cashback: one bill earns MX$1,000 at most (MESITA-4831)", () => {
  const rates = { ...CASHBACK_DEFAULTS, returning_bps: 1000 };
  assertEquals(cashbackCents(rates, "returning", 1_000_000), CASHBACK_CAP_CENTS);
  assertEquals(cashbackCents(rates, "returning", 1_000_010), CASHBACK_CAP_CENTS);
  assertEquals(cashbackCents(rates, "returning", 10_000_000), CASHBACK_CAP_CENTS);
});

// ── MESITA-5158: the Prepay preview's order ──────────────────────────────
import {
  DEFAULT_PREVIEW_ORDER,
  type PreviewOrderKey,
  previewOrderFrom,
  readPreviewOrder,
} from "./cashback.ts";

Deno.test("preview order: a permutation of the four keys reads; anything else is null (MESITA-5158)", () => {
  const custom: PreviewOrderKey[] = ["voucher_1000", "voucher_welcome", "voucher_5000", "voucher_200"];
  assertEquals(previewOrderFrom(custom), custom);
  for (const bad of [
    ["voucher_welcome", "voucher_welcome", "voucher_200", "voucher_5000"],
    ["voucher_welcome", "voucher_1000", "voucher_200"],
    ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_story"],
    "voucher_welcome",
    null,
  ]) {
    assertEquals(previewOrderFrom(bad), null, JSON.stringify(bad));
  }
  assertEquals(previewOrderFrom([...DEFAULT_PREVIEW_ORDER]), [...DEFAULT_PREVIEW_ORDER]);
});

Deno.test("preview order: a failed or bad read is the fixed order, never a throw (MESITA-5158)", async () => {
  const client = (result: unknown) =>
    ({
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(result) }) }) }),
    }) as unknown as Parameters<typeof readPreviewOrder>[0];
  assertEquals(await readPreviewOrder(client({ data: null, error: { message: "column does not exist" } })), [...DEFAULT_PREVIEW_ORDER]);
  assertEquals(await readPreviewOrder(client({ data: { preview_order: ["voucher_200"] }, error: null })), [...DEFAULT_PREVIEW_ORDER]);
  assertEquals(await readPreviewOrder(client({ data: null, error: null })), [...DEFAULT_PREVIEW_ORDER]);
  const custom = ["voucher_200", "voucher_welcome", "voucher_1000", "voucher_5000"];
  assertEquals(await readPreviewOrder(client({ data: { preview_order: custom }, error: null })), custom);
});
