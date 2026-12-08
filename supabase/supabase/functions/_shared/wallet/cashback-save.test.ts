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
import { feeStamp, packageStamp, voucherPriceStamp } from "./cashback.ts";

const SEED = {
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

// MESITA-6354: the voucher prices, the three voucher bonuses and the fee left
// this door for Admin › Pricing; the fee is locked at 5 %.
Deno.test("a save naming a price, a voucher bonus or the fee is refused before anything is read or written (MESITA-6354)", async () => {
  const cases: [Record<string, unknown>, string][] = [
    [{ voucher_fee_bps: 700 }, "fee_locked"],
    [{ voucher_fee_min_bps: 200 }, "fee_locked"],
    [{ voucher_fee_max_bps: 1000 }, "fee_locked"],
    [{ small_bonus_bps: 1200 }, "moved_to_pricing"],
    [{ medium_bonus_bps: 2000 }, "moved_to_pricing"],
    [{ big_bonus_bps: 4000 }, "moved_to_pricing"],
    [{ voucher_base_cents: { mxn: 15000 } }, "moved_to_pricing"],
    [{ big_price_mult: 50 }, "moved_to_pricing"],
    [{ voucher_prices_cents: { small: { mxn: 10000 } } }, "moved_to_pricing"],
    [{ welcome_bonus_bps: 4000, voucher_fee_bps: 500 }, "fee_locked"],
  ];
  for (const [body, code] of cases) {
    const f = fakeAdmin();
    const res = await save(f, { expected_package_stamp: pkgStampOf(f), expected_fee_stamp: feeStampOf(f), ...body });
    assertEquals([res.status, (await res.json()).code], [400, code], JSON.stringify(body));
    assertEquals([f.state.writes.length, f.state.priceReads], [0, 0]);
    assertEquals(f.state.row, structuredClone(SEED));
  }
});

Deno.test("a Welcome bonus save from a tab opened before another admin's save answers 409 and writes nothing; so does one with no stamp (MESITA-6016)", async () => {
  const f = fakeAdmin();
  const loaded = pkgStampOf(f);
  const other = await raw(f, { expected_package_stamp: loaded, welcome_bonus_bps: 4000 });
  assertEquals(other.status, 200);
  const before = structuredClone(f.state.row);
  const stale = await raw(f, { expected_package_stamp: loaded, returning_bps: 400 });
  assertEquals(stale.status, 409);
  assertEquals((await stale.json()).code, "config_conflict");
  for (const stamp of [undefined, null, "", 7]) {
    const res = await raw(f, { expected_package_stamp: stamp, returning_bps: 400 });
    assertEquals(res.status, 409, JSON.stringify(stamp));
  }
  assertEquals(f.state.writes.length, 1);
  assertEquals(f.state.row, before);
  const next = (await other.json()).package_stamp;
  assertEquals((await raw(f, { expected_package_stamp: next, returning_bps: 400 })).status, 200);
  assertEquals([f.state.row!.welcome_bonus_bps, f.state.row!.returning_bps], [4000, 400]);
});
