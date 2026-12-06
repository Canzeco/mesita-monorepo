// MESITA-5586: the package's save writes the voucher prices. A price is
// guest money charged through Stripe, so the door's rules are pinned here:
// what is sent is merged over what is saved and the WHOLE configuration is
// checked; no base × multiplier passes Stripe's 99,999,999; a save with no
// price writes no price column.
// MESITA-5634: the write is judged against the STORED row (the fake below
// models the real statements: an INSERT ... ON CONFLICT is judged on the
// column defaults first, an UPDATE on the stored row), each broken rule
// answers its own sentence, no base goes under Stripe's minimum charge, and a
// price save carries the stamp its page read: a stale one, a missing one, or
// a save another save landed under answers 409 and writes nothing.
// MESITA-6016: the bonuses and the fee carry their own stamps the same way: a
// tab opened before another admin's save cannot undo it.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { saveCashbackDefaults } from "./cashback-save.ts";
import { feeStamp, packageStamp, voucherBaseFloorCents, voucherPriceStamp } from "./cashback.ts";
import { MIN_CHARGE_CENTS, VOUCHER_CURRENCY_LIST, VOUCHER_PRICE_MAX_CENTS } from "./money.ts";

const SEED = {
  welcome_bps: 0,
  returning_bps: 500,
  welcome_bonus_bps: 5000,
  small_bonus_bps: 1000,
  medium_bonus_bps: 1500,
  big_bonus_bps: 5000,
  preview_order: ["voucher_welcome", "voucher_1000", "voucher_200", "voucher_5000"],
  voucher_fee_min_bps: 500,
  voucher_fee_max_bps: 500,
  voucher_fee_bps: 500,
  voucher_base_cents: { mxn: 10000, usd: 500, cad: 500 } as Record<string, number>,
  welcome_price_mult: 1,
  small_price_mult: 1,
  medium_price_mult: 10,
  big_price_mult: 100,
  updated_at: "2026-12-01T00:00:00.000000+00:00",
};
type Row = typeof SEED;

/** The four price CHECKs on cashback_defaults, by name: the first one a row
 *  breaks, or null. */
function brokenCheck(r: Row): string | null {
  const b = r.voucher_base_cents;
  const bases = ["mxn", "usd", "cad"].map((c) => b?.[c]);
  if (!b || Object.keys(b).length !== 3 || !bases.every((v) => Number.isInteger(v) && v >= 100 && v <= 1_000_000)) return "cashback_defaults_voucher_base_check";
  const mults = [r.welcome_price_mult, r.small_price_mult, r.medium_price_mult, r.big_price_mult];
  if (!mults.every((m) => m >= 1 && m <= 1000)) return "cashback_defaults_price_mult_range_check";
  if (!(r.small_price_mult <= r.medium_price_mult && r.medium_price_mult <= r.big_price_mult)) return "cashback_defaults_price_mult_ladder_check";
  if (Math.max(...bases) * Math.max(...mults) > 99_999_999) return "cashback_defaults_voucher_price_cap_check";
  return null;
}
const checkError = (name: string) => ({ code: "23514", message: `new row for relation "cashback_defaults" violates check constraint "${name}"` });

/** The one-row table as Postgres writes it. A read answers the row as it is
 *  when the read is made; a write lands after every read already in flight.
 *    upsert  INSERT ... ON CONFLICT: the CHECKs judge the tuple to insert,
 *            the sent columns over the COLUMN DEFAULTS, before the conflict
 *            is even seen; then the update of the stored row is judged too.
 *    update  UPDATE ... WHERE every .eq() holds: no row when one does not;
 *            the CHECKs judge the stored row with the patch laid over it. */
function fakeAdmin(opts: { priceReadError?: { code: string; message: string }; row?: Partial<Row> | null; writeError?: { code: string; message: string } } = {}) {
  const state = {
    row: (opts.row === null ? null : { ...structuredClone(SEED), ...structuredClone(opts.row ?? {}) }) as Row | null,
    writes: [] as Record<string, unknown>[],
    priceReads: 0,
    statements: [] as string[],
  };
  const land = (statement: string, sent: Record<string, unknown>, next: Row) => {
    if (opts.writeError) return { data: null, error: opts.writeError };
    const broken = brokenCheck(next);
    if (broken) return { data: null, error: checkError(broken) };
    state.statements.push(statement);
    state.writes.push(sent);
    state.row = next;
    return { data: structuredClone(next), error: null };
  };
  const admin = {
    from: (table: string) => {
      assertEquals(table, "cashback_defaults");
      return {
        select: (cols: string) => ({
          eq: () => ({
            maybeSingle: () => {
              const snapshot = structuredClone(state.row);
              if (cols.includes("voucher_base_cents")) {
                state.priceReads++;
                if (opts.priceReadError) return Promise.resolve({ data: null, error: opts.priceReadError });
              }
              return Promise.resolve({ data: snapshot, error: null });
            },
          }),
        }),
        upsert: (sent: Record<string, unknown>) => ({
          select: () => ({
            single: async () => {
              await new Promise((r) => setTimeout(r, 0));
              const inserted = { ...structuredClone(SEED), ...sent } as Row;
              const broken = brokenCheck(inserted);
              if (broken) return { data: null, error: checkError(broken) };
              return land("upsert", sent, state.row ? ({ ...state.row, ...sent } as Row) : inserted);
            },
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          const where: [string, unknown][] = [];
          const chain = {
            eq: (col: string, value: unknown) => {
              where.push([col, value]);
              return chain;
            },
            select: () => ({
              maybeSingle: async () => {
                await new Promise((r) => setTimeout(r, 0));
                const row = state.row as Record<string, unknown> | null;
                const matches = !!row && where.every(([col, value]) => (col === "id" ? value === true : row[col] === value));
                if (!matches) return { data: null, error: null };
                return land("update", patch, { ...state.row, ...patch } as Row);
              },
            }),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { admin, state };
}

const USER = { id: "u1", email: "pato@mesita" };
/** The stamp admin-voucher-prices-get would answer for the row as it is now. */
const stampOf = (f: ReturnType<typeof fakeAdmin>) => voucherPriceStamp((f.state.row ?? SEED) as Row);
/** The bonuses' and the fee's stamps admin-voucher-prices-get would answer now (MESITA-6016). */
const pkgStampOf = (f: ReturnType<typeof fakeAdmin>) => packageStamp((f.state.row ?? SEED) as Row);
const feeStampOf = (f: ReturnType<typeof fakeAdmin>) => {
  const r = (f.state.row ?? SEED) as Row;
  return feeStamp({ min_bps: r.voucher_fee_min_bps, max_bps: r.voucher_fee_max_bps, fee_bps: r.voucher_fee_bps });
};
const raw = (f: ReturnType<typeof fakeAdmin>, body: Record<string, unknown>) => saveCashbackDefaults({ admin: f.admin, user: USER }, body);
/** A price save from a page that has just loaded: it carries the current stamp. */
const save = (f: ReturnType<typeof fakeAdmin>, body: Record<string, unknown>) => raw(f, { expected_price_stamp: stampOf(f), ...body });

Deno.test("a price save writes the new base and multiplier, answers the stored row, and keeps every number not sent (MESITA-5586)", async () => {
  const f = fakeAdmin();
  const res = await save(f, { voucher_base_cents: { mxn: 15000 }, big_price_mult: 50 });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.cashback_defaults.voucher_base_cents, { mxn: 15000, usd: 500, cad: 500 });
  assertEquals(body.cashback_defaults.big_price_mult, 50);
  assertEquals(body.cashback_defaults.medium_price_mult, 10);
  // The bonuses and the fee ride along unchanged.
  assertEquals(f.state.row!.small_bonus_bps, 1000);
  assertEquals(f.state.row!.voucher_fee_bps, 500);
  assertEquals(f.state.writes.length, 1);
  // The answer's stamp is the stored prices': the page's next save passes with it.
  assertEquals(body.price_stamp, stampOf(f));
  assertEquals((await raw(f, { expected_price_stamp: body.price_stamp, big_price_mult: 60 })).status, 200);
});

Deno.test("a save with no price key reads no price, needs no stamp and writes no price column: a bonus save never moves a price (MESITA-5586)", async () => {
  const f = fakeAdmin({ priceReadError: { code: "XX000", message: "prices unreadable" } });
  const res = await raw(f, { expected_package_stamp: pkgStampOf(f), big_bonus_bps: 4000 });
  assertEquals(res.status, 200);
  assertEquals(f.state.priceReads, 0);
  const sent = f.state.writes[0];
  for (const k of ["voucher_base_cents", "welcome_price_mult", "small_price_mult", "medium_price_mult", "big_price_mult"]) assertEquals(k in sent, false, k);
  assertEquals(f.state.row!.voucher_base_cents, SEED.voucher_base_cents);
});

Deno.test("a price save whose saved prices cannot be read writes nothing (MESITA-5586)", async () => {
  const f = fakeAdmin({ priceReadError: { code: "XX000", message: "prices unreadable" } });
  const res = await save(f, { big_price_mult: 50 });
  assertEquals(res.status, 500);
  assertEquals(f.state.writes.length, 0);
});

Deno.test("no base × multiplier above 99,999,999 saves; the sentence names the voucher, the currency and Stripe's limit (MESITA-5586)", async () => {
  // 99,999,999 = 729,927 × 137: the limit itself saves, one centavo more does not.
  const exact = fakeAdmin();
  assertEquals((await save(exact, { voucher_base_cents: { mxn: 729_927 }, big_price_mult: 137 })).status, 200);
  assertEquals(exact.state.row!.voucher_base_cents.mxn * exact.state.row!.big_price_mult, VOUCHER_PRICE_MAX_CENTS);

  const f = fakeAdmin();
  for (const body of [
    { voucher_base_cents: { mxn: 729_928 }, big_price_mult: 137 },
    // One number alone, checked against the SAVED others: Big ×100 on a MX$10,000 base is 100,000,000.
    { voucher_base_cents: { mxn: 1_000_000 } },
    { voucher_base_cents: { usd: 1_000_000 } },
    { welcome_price_mult: 1000, voucher_base_cents: { cad: 200_000 } },
  ]) {
    const res = await save(f, body);
    assertEquals(res.status, 400, JSON.stringify(body));
    const out = await res.json();
    assertEquals(out.code, "invalid_prices");
    assertEquals(out.error.includes("999,999.99"), true, out.error);
  }
  const big = await (await save(f, { voucher_base_cents: { mxn: 1_000_000 } })).json();
  assertEquals(big.error, "Big in MXN would cost MX$1,000,000: a price must be at most MX$999,999.99, the most Stripe charges.");
  assertEquals(f.state.writes.length, 0);
});

Deno.test("the price ranges and the size ladder are refused before the row sees them (MESITA-5586)", async () => {
  const f = fakeAdmin();
  for (const body of [
    { voucher_base_cents: { mxn: 99 } },
    { voucher_base_cents: { mxn: 1_000_001 } },
    { voucher_base_cents: { mxn: 10000.5 } },
    { voucher_base_cents: { mxn: "10000" } },
    { voucher_base_cents: { eur: 500 } },
    { voucher_base_cents: [10000] },
    { voucher_base_cents: null },
    { welcome_price_mult: 0 },
    { big_price_mult: 1001 },
    { small_price_mult: 1.5 },
    { small_price_mult: "2" },
    { medium_price_mult: 101 },
    { small_price_mult: 11 },
  ]) {
    const res = await save(f, body as Record<string, unknown>);
    assertEquals(res.status, 400, JSON.stringify(body));
    assertEquals((await res.json()).code, "invalid_prices", JSON.stringify(body));
  }
  assertEquals(f.state.writes.length, 0);
  assertEquals(f.state.row, SEED);
});

Deno.test("a broken ladder, an out-of-range multiplier, an out-of-range base and a price over the cap each answer their own sentence (MESITA-5634)", async () => {
  const f = fakeAdmin();
  const sentence = async (body: Record<string, unknown>) => (await (await save(f, body)).json()).error;
  assertEquals(await sentence({ small_price_mult: 11 }), "Small's multiplier must be at most Medium's.");
  assertEquals(await sentence({ medium_price_mult: 101 }), "Medium's multiplier must be at most Big's.");
  assertEquals(await sentence({ big_price_mult: 1001 }), "Big's multiplier must be a whole number between 1 and 1000.");
  assertEquals(await sentence({ voucher_base_cents: { usd: 1_000_001 } }), "The USD base price must be between US$1 and US$10,000.");
  assertEquals(await sentence({ voucher_base_cents: { usd: 1_000_000 } }), "Big in USD would cost US$1,000,000: a price must be at most US$999,999.99, the most Stripe charges.");
  assertEquals(f.state.writes.length, 0);
});

Deno.test("the row's own CHECKs answer their own sentence too, never one sentence for all four (MESITA-5634)", async () => {
  const sentences = new Set<string>();
  for (
    const [name, words] of [
      ["cashback_defaults_voucher_base_check", "Each base price must be a whole number of cents between 1.00 and 10,000.00"],
      ["cashback_defaults_price_mult_range_check", "Each multiplier must be a whole number between 1 and 1000."],
      ["cashback_defaults_price_mult_ladder_check", "Small's multiplier must be at most Medium's, and Medium's at most Big's."],
      ["cashback_defaults_voucher_price_cap_check", "A price must be at most 999,999.99, the most Stripe charges."],
    ]
  ) {
    const f = fakeAdmin({ writeError: checkError(name) });
    const res = await save(f, { big_price_mult: 50 });
    assertEquals(res.status, 400, name);
    const out = await res.json();
    assertEquals(out.code, "invalid_prices", name);
    assertEquals(out.error.includes(words), true, out.error);
    sentences.add(out.error);
  }
  assertEquals(sentences.size, 4);
});

Deno.test("a save of one price key is judged on the stored prices with that key laid over them, not on the column defaults (MESITA-5634)", async () => {
  // Stored: Medium ×50, Big ×200 (the defaults are ×10 and ×100).
  const stored = { medium_price_mult: 50, big_price_mult: 200 };
  // Small ×20 is under the stored Medium ×50: it saves. Judged on the
  // defaults (an INSERT ... ON CONFLICT) it is over Medium ×10: 23514.
  const ok = fakeAdmin({ row: stored });
  const res = await save(ok, { small_price_mult: 20 });
  assertEquals(res.status, 200);
  assertEquals(ok.state.statements, ["update"]);
  assertEquals([ok.state.row!.small_price_mult, ok.state.row!.medium_price_mult, ok.state.row!.big_price_mult], [20, 50, 200]);
  // Only the key that was sent is written over the stored row.
  assertEquals("medium_price_mult" in ok.state.writes[0], false);

  // Small ×60 is over the stored Medium ×50: refused, in the ladder's words.
  const bad = fakeAdmin({ row: stored });
  const refused = await save(bad, { small_price_mult: 60 });
  assertEquals(refused.status, 400);
  assertEquals((await refused.json()).error, "Small's multiplier must be at most Medium's.");
  // Big ×40 alone passes on the defaults (Medium ×10) but is under the
  // stored Medium ×50.
  assertEquals((await save(bad, { big_price_mult: 40 })).status, 400);
  assertEquals(bad.state.writes.length, 0);
});

Deno.test("with no row yet, the insert carries the whole judged configuration (MESITA-5634)", async () => {
  const f = fakeAdmin({ row: null });
  const res = await save(f, { voucher_base_cents: { mxn: 20000 } });
  assertEquals(res.status, 200);
  assertEquals(f.state.statements, ["upsert"]);
  assertEquals(f.state.writes[0].voucher_base_cents, { mxn: 20000, usd: 500, cad: 500 });
  assertEquals(f.state.writes[0].big_price_mult, 100);
});

Deno.test("a base below Stripe's minimum charge is refused and nothing is written; the minimum itself saves (MESITA-5634)", async () => {
  // The one constant: every selling currency has a minimum, and MXN's is
  // above the row's own 1.00 floor.
  for (const r of VOUCHER_CURRENCY_LIST) assertEquals(voucherBaseFloorCents()[r.code.toLowerCase()], MIN_CHARGE_CENTS[r.code.toLowerCase()]);
  assertEquals(MIN_CHARGE_CENTS.mxn, 1000);

  const f = fakeAdmin();
  for (const mxn of [100, 500, 999]) {
    const res = await save(f, { voucher_base_cents: { mxn } });
    assertEquals(res.status, 400, String(mxn));
    const out = await res.json();
    assertEquals(out.code, "invalid_prices");
    assertEquals(out.error, "The MXN base price must be at least 10.00, the least Stripe charges.");
  }
  assertEquals(f.state.writes.length, 0);
  assertEquals(f.state.row, SEED);

  // A stored base already under the minimum is not waved through by a save
  // of another number: the whole configuration is judged.
  const low = fakeAdmin({ row: { voucher_base_cents: { mxn: 500, usd: 500, cad: 500 } } });
  assertEquals((await save(low, { big_price_mult: 50 })).status, 400);
  assertEquals(low.state.writes.length, 0);

  assertEquals((await save(f, { voucher_base_cents: { mxn: 1000 } })).status, 200);
  assertEquals(f.state.row!.voucher_base_cents.mxn, 1000);
});

Deno.test("a price save with a stale stamp, or with none, answers 409 and writes nothing (MESITA-5634)", async () => {
  const f = fakeAdmin();
  const loaded = stampOf(f);
  // Another admin's save lands after this page loaded.
  assertEquals((await save(f, { voucher_base_cents: { mxn: 12000 } })).status, 200);
  const before = structuredClone(f.state.row);

  const stale = await raw(f, { expected_price_stamp: loaded, big_price_mult: 50 });
  assertEquals(stale.status, 409);
  const out = await stale.json();
  assertEquals(out.code, "config_conflict");
  assertEquals(out.error, "The voucher prices changed since this page loaded. Reload, then save.");

  for (const stamp of [undefined, null, "", 7, { v: 1 }]) {
    const res = await raw(f, { expected_price_stamp: stamp, big_price_mult: 50 });
    assertEquals(res.status, 409, JSON.stringify(stamp));
    assertEquals((await res.json()).code, "config_conflict");
  }
  // A stale stamp is refused before the rules are read: never a rule's
  // sentence about prices the page did not show.
  assertEquals((await raw(f, { expected_price_stamp: loaded, big_price_mult: 5000 })).status, 409);

  assertEquals(f.state.writes.length, 1);
  assertEquals(f.state.row, before);
});

Deno.test("a bonus, order or fee save from the same page does not make the page's price stamp stale (MESITA-5634)", async () => {
  const f = fakeAdmin();
  const loaded = stampOf(f);
  assertEquals((await raw(f, { expected_package_stamp: pkgStampOf(f), big_bonus_bps: 4000 })).status, 200);
  assertEquals((await raw(f, { expected_fee_stamp: feeStampOf(f), voucher_fee_bps: 500 })).status, 200);
  const res = await raw(f, { expected_price_stamp: loaded, big_price_mult: 50 });
  assertEquals(res.status, 200);
  assertEquals(f.state.row!.big_price_mult, 50);
  assertEquals(f.state.row!.big_bonus_bps, 4000);
});

Deno.test("the race: two price saves from two pages that loaded the same prices; one lands, the other answers 409 and writes nothing (MESITA-5634)", async () => {
  const f = fakeAdmin();
  // One admin raises the base to MX$9,999.99 (Big: 99,999,900); another raises
  // Big to ×101 (on the base it read, MX$100: 1,010,000). Both are fine alone
  // and both carry the stamp of the prices they read; together they would
  // pass Stripe's limit.
  const [a, b] = await Promise.all([
    save(f, { voucher_base_cents: { mxn: 999_999 } }),
    save(f, { big_price_mult: 101 }),
  ]);
  assertEquals(f.state.priceReads, 2);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  const refused = await (a.status === 409 ? a : b).json();
  assertEquals(refused.code, "config_conflict");
  assertEquals(f.state.writes.length, 1);
  const row = f.state.row!;
  const dearest = Math.max(...Object.values(row.voucher_base_cents)) * Math.max(row.welcome_price_mult, row.small_price_mult, row.medium_price_mult, row.big_price_mult);
  assertEquals(dearest <= VOUCHER_PRICE_MAX_CENTS, true);
  // The losing page reloads (a fresh stamp) and its save is judged on the row
  // as it is now: the rule names itself.
  const again = await (await save(f, { big_price_mult: 101 })).json();
  assertEquals(again.error.startsWith("Big in MXN would cost"), true, again.error);
  assertEquals(f.state.writes.length, 1);
});

Deno.test("a bonus save from a tab opened before another admin's bonus save answers 409 and writes nothing; so does one with no stamp (MESITA-6016)", async () => {
  const f = fakeAdmin();
  const loaded = pkgStampOf(f);
  // Another admin raises Big's bonus after this tab loaded.
  const other = await raw(f, { expected_package_stamp: loaded, big_bonus_bps: 4500 });
  assertEquals(other.status, 200);
  const before = structuredClone(f.state.row);

  // The old tab saves Medium only: it would have written Big back to 50 %.
  const stale = await raw(f, { expected_package_stamp: loaded, medium_bonus_bps: 2000 });
  assertEquals(stale.status, 409);
  const out = await stale.json();
  assertEquals(out.code, "config_conflict");
  assertEquals(out.error, "The bonuses changed since this page loaded. Reload, then save.");
  for (const stamp of [undefined, null, "", 7]) {
    const res = await raw(f, { expected_package_stamp: stamp, medium_bonus_bps: 2000 });
    assertEquals(res.status, 409, JSON.stringify(stamp));
    assertEquals((await res.json()).code, "config_conflict");
  }
  assertEquals(f.state.writes.length, 1);
  assertEquals(f.state.row, before);
  assertEquals(f.state.row!.big_bonus_bps, 4500);

  // The other admin's answer carries the next stamp: a reloaded tab saves.
  const next = (await other.json()).package_stamp;
  assertEquals(next, pkgStampOf(f));
  assertEquals((await raw(f, { expected_package_stamp: next, medium_bonus_bps: 2000 })).status, 200);
  assertEquals([f.state.row!.medium_bonus_bps, f.state.row!.big_bonus_bps], [2000, 4500]);
});

Deno.test("a fee save from a tab opened before another admin's fee save answers 409 and writes nothing; so does one with no stamp (MESITA-6016)", async () => {
  const f = fakeAdmin();
  const loaded = feeStampOf(f);
  const other = await raw(f, { expected_fee_stamp: loaded, voucher_fee_max_bps: 800 });
  assertEquals(other.status, 200);
  const before = structuredClone(f.state.row);

  const stale = await raw(f, { expected_fee_stamp: loaded, voucher_fee_min_bps: 500, voucher_fee_max_bps: 500, voucher_fee_bps: 500 });
  assertEquals(stale.status, 409);
  const out = await stale.json();
  assertEquals(out.code, "config_conflict");
  assertEquals(out.error, "Mesita's fee changed since this page loaded. Reload, then save.");
  for (const stamp of [undefined, null, ""]) {
    assertEquals((await raw(f, { expected_fee_stamp: stamp, voucher_fee_bps: 600 })).status, 409, JSON.stringify(stamp));
  }
  assertEquals(f.state.writes.length, 1);
  assertEquals(f.state.row, before);
  assertEquals(f.state.row!.voucher_fee_max_bps, 800);
  assertEquals((await other.json()).fee_stamp, feeStampOf(f));
});

Deno.test("the race: two bonus saves and two fee saves from pages that loaded the same row; one of each lands, the other answers 409 and writes nothing (MESITA-6016)", async () => {
  const f = fakeAdmin();
  const pkg = pkgStampOf(f);
  const [a, b] = await Promise.all([
    raw(f, { expected_package_stamp: pkg, big_bonus_bps: 4000 }),
    raw(f, { expected_package_stamp: pkg, medium_bonus_bps: 2000 }),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  assertEquals(f.state.writes.length, 1);
  // Exactly one of the two changes is stored, never one undoing the other.
  const r = f.state.row!;
  assertEquals((r.big_bonus_bps === 4000) !== (r.medium_bonus_bps === 2000), true);

  const fee = feeStampOf(f);
  const [c, d] = await Promise.all([
    raw(f, { expected_fee_stamp: fee, voucher_fee_max_bps: 900 }),
    raw(f, { expected_package_stamp: pkgStampOf(f), small_bonus_bps: 1200 }),
  ]);
  // Different sections, one row: the second write finds the row moved.
  assertEquals([c.status, d.status].sort(), [200, 409]);
  assertEquals(f.state.writes.length, 2);
});

Deno.test("a fee save does not make the page's bonus stamp stale, nor a bonus save its fee stamp (MESITA-6016)", async () => {
  const f = fakeAdmin();
  const pkg = pkgStampOf(f);
  const fee = feeStampOf(f);
  assertEquals((await raw(f, { expected_fee_stamp: fee, voucher_fee_max_bps: 700 })).status, 200);
  assertEquals((await raw(f, { expected_package_stamp: pkg, big_bonus_bps: 4000 })).status, 200);
  assertEquals((await raw(f, { expected_fee_stamp: feeStampOf(f), voucher_fee_bps: 600 })).status, 200);
  assertEquals([f.state.row!.big_bonus_bps, f.state.row!.voucher_fee_max_bps, f.state.row!.voucher_fee_bps], [4000, 700, 600]);
});
