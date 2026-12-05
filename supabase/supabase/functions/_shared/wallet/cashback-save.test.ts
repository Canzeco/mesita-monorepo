// MESITA-5586: the package's save writes the voucher prices. A price is
// guest money charged through Stripe, so the door's rules are pinned here:
// what is sent is merged over what is saved and the WHOLE configuration is
// checked; no base × multiplier passes Stripe's 99,999,999; a save with no
// price writes no price column; and when two saves meet, the row's CHECK
// refuses the second and the door answers invalid_prices, never a 500.
import { assertEquals } from "jsr:@std/assert@1";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { saveCashbackDefaults } from "./cashback-save.ts";
import { VOUCHER_PRICE_MAX_CENTS } from "./money.ts";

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
};
type Row = typeof SEED;

/** The one-row table with the row's own price cap
 *  (cashback_defaults_voucher_price_cap_check): a read answers the row as it
 *  is when the read is made; a write lands on the row as it is THEN, so two
 *  saves that read the same row meet at the CHECK, as in Postgres. */
function fakeAdmin(opts: { priceReadError?: { code: string; message: string } } = {}) {
  const state = { row: structuredClone(SEED) as Row, writes: [] as Record<string, unknown>[], priceReads: 0 };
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
              // The write lands after every read already in flight.
              await new Promise((r) => setTimeout(r, 0));
              const next = { ...state.row, ...sent } as Row;
              const dearest = Math.max(...Object.values(next.voucher_base_cents)) *
                Math.max(next.welcome_price_mult, next.small_price_mult, next.medium_price_mult, next.big_price_mult);
              if (dearest > 99_999_999) {
                return {
                  data: null,
                  error: { code: "23514", message: 'new row for relation "cashback_defaults" violates check constraint "cashback_defaults_voucher_price_cap_check"' },
                };
              }
              state.writes.push(sent);
              state.row = next;
              return { data: structuredClone(next), error: null };
            },
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;
  return { admin, state };
}

const USER = { id: "u1", email: "pato@mesita" };
const save = (f: ReturnType<typeof fakeAdmin>, body: Record<string, unknown>) => saveCashbackDefaults({ admin: f.admin, user: USER }, body);

Deno.test("a price save writes the new base and multiplier, answers the stored row, and keeps every number not sent (MESITA-5586)", async () => {
  const f = fakeAdmin();
  const res = await save(f, { voucher_base_cents: { mxn: 15000 }, big_price_mult: 50 });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.cashback_defaults.voucher_base_cents, { mxn: 15000, usd: 500, cad: 500 });
  assertEquals(body.cashback_defaults.big_price_mult, 50);
  assertEquals(body.cashback_defaults.medium_price_mult, 10);
  // The bonuses and the fee ride along unchanged.
  assertEquals(f.state.row.small_bonus_bps, 1000);
  assertEquals(f.state.row.voucher_fee_bps, 500);
  assertEquals(f.state.writes.length, 1);
});

Deno.test("a save with no price key reads no price and writes no price column: a bonus save never moves a price (MESITA-5586)", async () => {
  const f = fakeAdmin({ priceReadError: { code: "XX000", message: "prices unreadable" } });
  const res = await save(f, { big_bonus_bps: 4000 });
  assertEquals(res.status, 200);
  assertEquals(f.state.priceReads, 0);
  const sent = f.state.writes[0];
  for (const k of ["voucher_base_cents", "welcome_price_mult", "small_price_mult", "medium_price_mult", "big_price_mult"]) assertEquals(k in sent, false, k);
  assertEquals(f.state.row.voucher_base_cents, SEED.voucher_base_cents);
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
  assertEquals(exact.state.row.voucher_base_cents.mxn * exact.state.row.big_price_mult, VOUCHER_PRICE_MAX_CENTS);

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
  assertEquals(big.error, "Big in MXN would cost 1,000,000.00: a price must be at most 999,999.99, the most Stripe charges.");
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

Deno.test("the race: two saves that each pass on the row they read meet at the row's CHECK; the second answers invalid_prices and the row never holds a price above the limit (MESITA-5586)", async () => {
  const f = fakeAdmin();
  // One admin raises the base to MX$9,999.99 (Big: 99,999,900); another raises
  // Big to ×101 (on the base it read, MX$100: 1,010,000). Both are fine alone.
  const [a, b] = await Promise.all([
    save(f, { voucher_base_cents: { mxn: 999_999 } }),
    save(f, { big_price_mult: 101 }),
  ]);
  assertEquals(f.state.priceReads, 2);
  assertEquals([a.status, b.status].sort(), [200, 400]);
  const refused = await (a.status === 400 ? a : b).json();
  assertEquals(refused.code, "invalid_prices");
  assertEquals(f.state.writes.length, 1);
  const row = f.state.row;
  const dearest = Math.max(...Object.values(row.voucher_base_cents)) * Math.max(row.welcome_price_mult, row.small_price_mult, row.medium_price_mult, row.big_price_mult);
  assertEquals(dearest <= VOUCHER_PRICE_MAX_CENTS, true);
  // The same save again, on the row as it is now, names the rule itself.
  const again = await (await save(f, { big_price_mult: 101 })).json();
  assertEquals(again.error.startsWith("Big in MXN would cost"), true, again.error);
});
