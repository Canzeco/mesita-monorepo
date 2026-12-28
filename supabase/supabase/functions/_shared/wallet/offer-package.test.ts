// MESITA-5134 — one package for every place. Its numbers live in the
// cashback_defaults row (seeded by 20261128230000_offers_one_package.sql,
// Medium moved to +20 % by 20270130140100_medium_bonus_20.sql, MESITA-6652,
// Big to +20 % by 20270131020000_two_vouchers_small_and_big.sql, MESITA-6667,
// Small +5 %, Medium and Big +10 % by 20270211234200_voucher_bonus_5_10.sql, MESITA-8046,
// Big to +20 % and Medium's price to MX$500 by 20270212000200_three_vouchers.sql, MESITA-8092),
// fall back to OFFER_PACKAGE in money.ts, and are printed by the landing from
// apps/web-landing/src/lib/offer-numbers.ts. MESITA-5145: Cashback is off in
// the MVP, so the landing prints no cashback number; the seed keeps 5 %. A promise on the landing is a
// promise to guests, so the three are pinned equal; the weekly pipeline-audit
// compares the landing with the LIVE row (an Admin save).
import { assertEquals } from "jsr:@std/assert@1";
import { OFFER_PACKAGE, VOUCHER_CURRENCY_LIST, VOUCHER_SIZES } from "./money.ts";

const LANDING = new URL("../../../../../apps/web-landing/src/lib/offer-numbers.ts", import.meta.url);
/** The migrations that set the package's numbers, oldest first: a later one's
 *  values replace an earlier one's. */
const MIGRATIONS = [
  "20261128230000_offers_one_package.sql",
  "20270130140100_medium_bonus_20.sql",
  "20270131020000_two_vouchers_small_and_big.sql",
  "20270211234200_voucher_bonus_5_10.sql",
  "20270212000200_three_vouchers.sql",
].map((name) => new URL(`../../../migrations/${name}`, import.meta.url));

/** The landing's OFFER_NUMBERS, parsed from its source (never imported or edited here). */
async function landingNumbers(): Promise<Record<string, number>> {
  const src = await Deno.readTextFile(LANDING);
  const body = /OFFER_NUMBERS\s*=\s*\{([^}]*)\}/.exec(src)?.[1];
  if (!body) throw new Error("OFFER_NUMBERS not found in offer-numbers.ts");
  return Object.fromEntries([...body.matchAll(/(\w+)\s*:\s*([\d_]+)/g)].map((m) => [m[1], Number(m[2].replaceAll("_", ""))]));
}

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

Deno.test("the landing's numbers equal the cashback_defaults seed and the code's fallback (MESITA-5134, MESITA-5145)", async () => {
  const landing = await landingNumbers();
  const seed = await seededNumbers();
  // Cashback is off in the MVP: the landing promises none.
  assertEquals("cashbackBps" in landing, false, "the landing prints no cashback number");
  const { returning_bps: _cashback, ...vouchers } = seed;
  const asSeed = {
    small_bonus_bps: landing.smallBonusBps,
    medium_bonus_bps: landing.mediumBonusBps,
    big_bonus_bps: landing.bigBonusBps,
  };
  assertEquals(asSeed, vouchers, "landing vs migration seed");
  assertEquals(seed, { ...OFFER_PACKAGE }, "migration seed vs money.ts OFFER_PACKAGE");
  assertEquals(seed, { returning_bps: 500, small_bonus_bps: 500, medium_bonus_bps: 1000, big_bonus_bps: 2000 });
});

Deno.test("the landing's voucher prices equal the code's seed prices (MESITA-5551, MESITA-6129)", async () => {
  const landing = await landingNumbers();
  const mxn = VOUCHER_CURRENCY_LIST.find((c) => c.code === "MXN")!;
  assertEquals(
    [landing.baseMxn, landing.smallMult, landing.mediumMult, landing.bigMult],
    [mxn.small, VOUCHER_SIZES.voucher_200.multiplier, VOUCHER_SIZES.voucher_1000.multiplier, VOUCHER_SIZES.voucher_5000.multiplier],
  );
  // MESITA-8092: Medium's price is typed, not a multiple; the landing holds it whole.
  assertEquals(landing.mediumMxn, mxn.medium);
  assertEquals(landing.mediumMxn, 500);
});
