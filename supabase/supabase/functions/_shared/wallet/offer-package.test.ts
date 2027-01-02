// MESITA-5134 — one package for every place. Its numbers live in the
// cashback_defaults row (seeded by 20261128230000_offers_one_package.sql,
// Medium moved to +20 % by 20270130140100_medium_bonus_20.sql, MESITA-6652,
// Big to +20 % by 20270131020000_two_vouchers_small_and_big.sql, MESITA-6667,
// Small +5 %, Medium and Big +10 % by 20270211234200_voucher_bonus_5_10.sql, MESITA-8046,
// Big to +20 % and Medium's price to MX$500 by 20270212000200_three_vouchers.sql, MESITA-8092)
// and fall back to OFFER_PACKAGE in money.ts. The two are pinned equal: a
// database without the row pays what a seeded one does.
import { assertEquals } from "jsr:@std/assert@1";
import { OFFER_PACKAGE, VOUCHER_CURRENCY_LIST, VOUCHER_SIZES } from "./money.ts";

/** The migrations that set the package's numbers, oldest first: a later one's
 *  values replace an earlier one's. */
const MIGRATIONS = [
  "20261128230000_offers_one_package.sql",
  "20270130140100_medium_bonus_20.sql",
  "20270131020000_two_vouchers_small_and_big.sql",
  "20270211234200_voucher_bonus_5_10.sql",
  "20270212000200_three_vouchers.sql",
].map((name) => new URL(`../../../migrations/${name}`, import.meta.url));

/** The values the migration sets on the cashback_defaults row. */
async function seededNumbers(): Promise<Record<string, number>> {
  const seed: Record<string, number> = {};
  for (const migration of MIGRATIONS) {
    const sql = await Deno.readTextFile(migration);
    const set = /update public\.cashback_defaults\s+set ([\s\S]*?)\s+where id\b/.exec(sql)?.[1];
    if (!set) throw new Error(`the cashback_defaults update is not in ${migration.pathname}`);
    for (const m of set.matchAll(/(\w+_bps)\s*=\s*(\d+)/g)) seed[m[1]] = Number(m[2]);
  }
  // Set by the first migration; the Welcome voucher is gone (MESITA-7490).
  delete seed.welcome_bonus_bps;
  return seed;
}

Deno.test("the cashback_defaults seed equals the code's fallback (MESITA-5134, MESITA-8092)", async () => {
  const seed = await seededNumbers();
  assertEquals(seed, { ...OFFER_PACKAGE }, "migration seed vs money.ts OFFER_PACKAGE");
  assertEquals(seed, { returning_bps: 500, small_bonus_bps: 500, medium_bonus_bps: 1000, big_bonus_bps: 2000 });
});

Deno.test("the code's peso seed prices: 200, a typed 500, and ten times the base (MESITA-6129, MESITA-8092)", () => {
  const mxn = VOUCHER_CURRENCY_LIST.find((c) => c.code === "MXN")!;
  assertEquals([mxn.small, mxn.medium], [200, 500]);
  assertEquals(
    [VOUCHER_SIZES.voucher_200.multiplier, VOUCHER_SIZES.voucher_1000.multiplier, VOUCHER_SIZES.voucher_5000.multiplier],
    [1, 5, 10],
  );
});
