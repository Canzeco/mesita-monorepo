// _shared/admin/config-section-money.test.ts — the `money` section
// (MESITA-5556): what the validator refuses, what a save leaves alone, and
// two saves that race.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { GONE_SECONDS, GUEST_GONE_SECONDS } from "../bills/pay-bill.ts";
import { moneyConfigFrom } from "../wallet/money-config.ts";
import {
  BILL_POLL_SECONDS,
  FX_NONE_STORED,
  GRACE_FLOOR_SECONDS,
  GRACE_SECONDS,
  MONEY_LIMITS,
  type MoneyFxRow,
  moneySectionFrom,
  readMoneySection,
  SEEN_STAMP_SECONDS,
  validateMoneyChanges,
} from "./config-section-money.ts";
import { CONFIG_SECTIONS, readConfigSection, writeConfigSection } from "./config-sections.ts";

type Row = Record<string, unknown>;
const USER = "11111111-2222-3333-4444-555555555555";

/** The row's nth updated_at: a real timestamp, as Postgres stamps it. A stamp
 *  that is not one never reaches the write (MESITA-5631). */
const stamp = (n: number) => `2026-12-04T10:00:${String(n).padStart(2, "0")}.000Z`;

/** The one app_config chain, with a real `where updated_at = $expected`: a
 *  filter that does not match writes nothing. `beforeWrite` runs between a
 *  handler's read and its write, where a racing save lands. */
function fakeAdmin(row: Row, hooks: { beforeWrite?: () => void } = {}): SupabaseClient {
  let writes = 0;
  const pick = (columns: string): Row => {
    const out: Row = {};
    for (const c of columns.split(",").map((s) => s.trim())) out[c] = structuredClone(row[c]);
    return out;
  };
  return {
    from() {
      return {
        select: (columns: string) => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: pick(columns), error: null }) }),
        }),
        update: (patch: Row) => {
          const filters: Array<[string, unknown]> = [];
          const land = () => {
            hooks.beforeWrite?.();
            const match = filters.every(([c, v]) => c === "id" || row[c] === v);
            if (match) Object.assign(row, patch, { updated_at: stamp(++writes) });
            return match;
          };
          // deno-lint-ignore no-explicit-any
          const chain: any = {
            eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
            select: (columns: string) => ({
              single: () => (land(), Promise.resolve({ data: pick(columns), error: null })),
              maybeSingle: () => Promise.resolve({ data: land() ? pick(columns) : null, error: null }),
            }),
          };
          return chain;
        },
      };
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

const save = (admin: SupabaseClient, body: Row) =>
  writeConfigSection({ admin, userId: USER, body: { section: "money", ...body } }, "money");

// ── The validator ───────────────────────────────────────────────────────────

Deno.test("money: a valid save passes through as sent", () => {
  assertEquals(
    validateMoneyChanges({
      buying_paused: true,
      guest_pay_window_minutes: 120,
      express_wallets: ["google_pay", "apple_pay", "google_pay"],
      guest_grace_seconds: 30,
      waiter_grace_seconds: 20,
    }),
    {
      ok: true,
      changes: {
        buying_paused: true,
        guest_pay_window_minutes: 120,
        // Canonical order, no repeats.
        express_wallets: ["apple_pay", "google_pay"],
        guest_grace_seconds: 30,
        waiter_grace_seconds: 20,
      },
    },
  );
  // [] is a value, not an absence: express off.
  assertEquals(validateMoneyChanges({ express_wallets: [] }), { ok: true, changes: { express_wallets: [] } });
  // Nothing sent, nothing changed.
  assertEquals(validateMoneyChanges({}), { ok: true, changes: {} });
});

Deno.test("money: a key the section does not own is ignored, never written", () => {
  assertEquals(
    validateMoneyChanges({ sending_live: true, settle_rows: 1, buying_paused: true }),
    { ok: true, changes: { buying_paused: true } },
  );
});

Deno.test("money: a bad value is refused by name, never coerced", () => {
  const refused: Array<[unknown, string]> = [
    [null, "config must be an object"],
    [[], "config must be an object"],
    ["paused", "config must be an object"],
    [{ buying_paused: "yes" }, "buying_paused must be true or false"],
    [{ buying_paused: null }, "buying_paused must be true or false"],
    [{ guest_pay_window_minutes: 4 }, "guest_pay_window_minutes must be an integer 5-120"],
    [{ guest_pay_window_minutes: 121 }, "guest_pay_window_minutes must be an integer 5-120"],
    [{ guest_pay_window_minutes: 7.5 }, "guest_pay_window_minutes must be an integer 5-120"],
    [{ guest_pay_window_minutes: "15" }, "guest_pay_window_minutes must be an integer 5-120"],
    [{ express_wallets: ["apple_pay", "paypal"] }, "express_wallets must be a list of apple_pay, google_pay"],
    [{ express_wallets: "apple_pay" }, "express_wallets must be a list of apple_pay, google_pay"],
    [{ guest_grace_seconds: -1 }, "guest_grace_seconds must be an integer 15-600"],
    [{ guest_grace_seconds: 0 }, "guest_grace_seconds must be an integer 15-600"],
    [{ guest_grace_seconds: 5 }, "guest_grace_seconds must be an integer 15-600"],
    [{ guest_grace_seconds: 14 }, "guest_grace_seconds must be an integer 15-600"],
    [{ guest_grace_seconds: 601 }, "guest_grace_seconds must be an integer 15-600"],
    [{ waiter_grace_seconds: 5 }, "waiter_grace_seconds must be an integer 15-600"],
    [{ waiter_grace_seconds: 14 }, "waiter_grace_seconds must be an integer 15-600"],
    [{ waiter_grace_seconds: -15 }, "waiter_grace_seconds must be an integer 15-600"],
    [{ waiter_grace_seconds: 15.5 }, "waiter_grace_seconds must be an integer 15-600"],
    [{ waiter_grace_seconds: "15" }, "waiter_grace_seconds must be an integer 15-600"],
  ];
  for (const [sent, message] of refused) {
    const r = validateMoneyChanges(sent);
    assertEquals(r.ok, false, `accepted ${JSON.stringify(sent)}`);
    if (!r.ok) assertStringIncludes(r.error, message);
  }
});

Deno.test("money: one bad key refuses the whole save", () => {
  const r = validateMoneyChanges({ buying_paused: true, waiter_grace_seconds: -1 });
  assertEquals(r.ok, false);
});

// ── What the section reads ──────────────────────────────────────────────────

Deno.test("money: the grace keys read the Pay Bill defaults until saved, 30 for the guest and 15 for the waiter", async () => {
  // MESITA-5823: Pato, Genesis E3/E5.
  assertEquals([GUEST_GONE_SECONDS, GONE_SECONDS], [30, 15]);
  for (const stored of [null, {}, { guest_grace_seconds: -3, waiter_grace_seconds: "x" }]) {
    const s = moneySectionFrom(stored);
    assertEquals([s.guest_grace_seconds, s.waiter_grace_seconds], [30, 15]);
  }
  // A value already saved in Admin wins over the default, the old 180 and 60
  // among them: the new defaults move nothing that was saved.
  const saved = moneySectionFrom({ guest_grace_seconds: 180, waiter_grace_seconds: 60 });
  assertEquals([saved.guest_grace_seconds, saved.waiter_grace_seconds], [180, 60]);
  // MESITA-5715: the card shows what the checkout obeys. A blob still holding
  // a grace under the floor reads the floor on both, never the default on the
  // card and less at the table.
  const low = moneySectionFrom({ guest_grace_seconds: 5, waiter_grace_seconds: 14 });
  assertEquals([low.guest_grace_seconds, low.waiter_grace_seconds], [GRACE_FLOOR_SECONDS, GRACE_FLOOR_SECONDS]);
  const res = await readConfigSection(fakeAdmin({ money_config: null, updated_at: stamp(0) }), "money");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.ok, true);
  assertEquals(body.config, {
    buying_paused: false,
    guest_pay_window_minutes: 5,
    express_wallets: ["apple_pay", "google_pay"],
    guest_grace_seconds: 30,
    waiter_grace_seconds: 15,
    closure_report_guests: 3,
    closure_report_days: 30,
  });
  assertEquals(body.updatedAt, stamp(0));
});

// ── What the card on Admin › Offers is told (MESITA-5595) ───────────────────

Deno.test("money: the ranges an answer carries are the ranges a save is refused by", async () => {
  const row: Row = { money_config: null, updated_at: stamp(0), updated_by: null };
  const read = await readMoneySection(fakeAdmin(row), CONFIG_SECTIONS.money, () => Promise.resolve([]));
  const { limits } = await read.json();
  assertEquals(limits, MONEY_LIMITS);
  assertEquals(Object.keys(limits).sort(), ["closure_report_days", "closure_report_guests", "guest_grace_seconds", "guest_pay_window_minutes", "waiter_grace_seconds"]);
  // Each end of each range saves; one step outside is refused. Read from the
  // answer, so a range that moves moves the screen with it.
  for (const [key, { min, max }] of Object.entries(limits as Record<string, { min: number; max: number }>)) {
    for (const inside of [min, max]) assertEquals(validateMoneyChanges({ [key]: inside }).ok, true, `${key} ${inside}`);
    for (const outside of [min - 1, max + 1]) assertEquals(validateMoneyChanges({ [key]: outside }).ok, false, `${key} ${outside}`);
  }
  // A save answers the ranges too, and no rate: the card keeps the one it read.
  const saved = await (await save(fakeAdmin(row), { config: { buying_paused: true }, expectedUpdatedAt: stamp(0) })).json();
  assertEquals(saved.limits, MONEY_LIMITS);
  assertEquals("fx" in saved, false);
});

Deno.test("money: the read carries each rate with its date, and a rate that cannot be read never fails it", async () => {
  const row: Row = { money_config: { buying_paused: true }, updated_at: stamp(0), updated_by: null };
  const rates: MoneyFxRow[] = [
    { quote: "MXN", rate: "18.4213", rate_date: "2026-12-04" },
    { quote: "CAD", rate: null, rate_date: null, error: "Exchange rate unavailable, try again later" },
  ];
  const res = await readMoneySection(fakeAdmin(row), CONFIG_SECTIONS.money, () => Promise.resolve(rates));
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.fx, rates);
  assertEquals(body.config.buying_paused, true);
  // The door's own reader, on a database that cannot answer: one row per
  // voucher currency but the dollar, each without a rate, and still a 200.
  const real = await readConfigSection(fakeAdmin(row), "money");
  assertEquals(real.status, 200);
  const fx = (await real.json()).fx as MoneyFxRow[];
  assertEquals(fx.map((r) => r.quote), ["MXN", "CAD"]);
  for (const r of fx) assertEquals([r.rate, r.rate_date], [null, null]);
  // Nothing was written by a read.
  assertEquals(row, { money_config: { buying_paused: true }, updated_at: stamp(0), updated_by: null });
});

// ── MESITA-5657: the read of the section only reads ─────────────────────────

type RateRow = { rate_date: string; quote: string; rate: string };

/** fakeAdmin plus fx_daily_rates as fxStore reads it. Anything but that one
 *  select chain on the rates table is recorded in `writes`. */
function fxAdmin(row: Row, rates: RateRow[]) {
  const writes: string[] = [];
  const base = fakeAdmin(row);
  const wrote = (verb: string) => () => (writes.push(verb), Promise.resolve({ data: null, error: null }));
  const table = {
    select: () => ({
      eq: (_c: string, quote: string) => ({
        order: () => ({
          limit: () => ({
            maybeSingle: () => {
              const newest = rates.filter((r) => r.quote === quote).sort((a, b) => b.rate_date.localeCompare(a.rate_date))[0];
              return Promise.resolve({
                data: newest ? { ...newest, source: "ecb", fetched_at: `${newest.rate_date}T16:00:00Z` } : null,
                error: null,
              });
            },
          }),
        }),
      }),
    }),
    insert: wrote("insert"),
    upsert: wrote("upsert"),
    update: wrote("update"),
    delete: wrote("delete"),
  };
  const admin = {
    // deno-lint-ignore no-explicit-any
    from: (name: string) => (name === "fx_daily_rates" ? table : (base as any).from(name)),
    // guest_credit_limit is a stable read (the status block, MESITA-7322);
    // any other rpc counts as a write.
    rpc: (name: string) => (name === "guest_credit_limit" ? Promise.resolve({ data: 2400000, error: null }) : wrote("rpc")()),
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
  return { admin, writes };
}

Deno.test("money: a read of the section calls no provider and writes no row, whatever rate is stored", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const stores: Record<"fresh" | "old" | "none", RateRow[]> = {
    // Fresh: today's rate is stored.
    fresh: [{ rate_date: today, quote: "MXN", rate: "18.42130000" }, { rate_date: today, quote: "CAD", rate: "1.39876543" }],
    // Old: the newest rows are years behind, a case that used to fetch and insert.
    old: [
      { rate_date: "2020-01-02", quote: "MXN", rate: "18.90000000" },
      { rate_date: "2020-01-03", quote: "MXN", rate: "18.87654321" },
      { rate_date: "2020-01-03", quote: "CAD", rate: "1.30000000" },
    ],
    // None at all: the other case that used to fetch and insert.
    none: [],
  };
  const expected: Record<keyof typeof stores, MoneyFxRow[]> = {
    fresh: [{ quote: "MXN", rate: "18.4213", rate_date: today }, { quote: "CAD", rate: "1.3988", rate_date: today }],
    // The newest stored one, under its own date.
    old: [{ quote: "MXN", rate: "18.8765", rate_date: "2020-01-03" }, { quote: "CAD", rate: "1.3000", rate_date: "2020-01-03" }],
    none: [
      { quote: "MXN", rate: null, rate_date: null, error: FX_NONE_STORED },
      { quote: "CAD", rate: null, rate_date: null, error: FX_NONE_STORED },
    ],
  };

  const realFetch = globalThis.fetch;
  const fetched: string[] = [];
  globalThis.fetch = ((input: unknown) => {
    fetched.push(String(input));
    return Promise.reject(new Error("the money read must not fetch"));
  }) as typeof fetch;
  try {
    for (const key of ["fresh", "old", "none"] as const) {
      const row: Row = { money_config: { buying_paused: true, sending_live: true }, updated_at: stamp(0), updated_by: null };
      const rates = structuredClone(stores[key]);
      const { admin, writes } = fxAdmin(row, rates);
      // The door's own reader, twice: the second read finds what the first did.
      for (let i = 0; i < 2; i++) {
        const res = await readConfigSection(admin, "money");
        assertEquals(res.status, 200, key);
        const body = await res.json();
        assertEquals(body.fx, expected[key], key);
        // The switches load whatever the rates say.
        assertEquals(body.config.buying_paused, true, key);
        assertEquals(body.limits, MONEY_LIMITS, key);
        // The read-only status rides along: the stored switches as they are.
        assertEquals([body.status.collect_fee, body.status.gifts_live, body.status.gift_wait_days, body.status.basket_max], [false, true, 90, 5], key);
        assertEquals(body.status.guest_credit_limit[0], { currency: "MXN", cents: 2400000 }, key);
        assertEquals(body.status.flags.every((f: { on: boolean }) => f.on === false), true, key);
      }
      assertEquals(fetched, [], `${key}: the read called out`);
      assertEquals(writes, [], `${key}: the read wrote`);
      assertEquals(rates, stores[key], `${key}: a rate row changed`);
      assertEquals(row, { money_config: { buying_paused: true, sending_live: true }, updated_at: stamp(0), updated_by: null }, key);
      // And the switches still save, with a rate or with none.
      const saved = await save(admin, { config: { buying_paused: false }, expectedUpdatedAt: stamp(0) });
      assertEquals(saved.status, 200, key);
      assertEquals(row.money_config, { buying_paused: false, sending_live: true }, key);
      assertEquals(fetched, [], `${key}: the save called out`);
      assertEquals(writes, [], `${key}: the save wrote a rate`);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

Deno.test("money: the section and the wallet's reader agree on the keys they share", () => {
  for (const stored of [null, { buying_paused: true, express_wallets: ["google_pay"], guest_pay_window_minutes: 45 }, { express_wallets: [] }]) {
    const section = moneySectionFrom(stored);
    const wallet = moneyConfigFrom(stored);
    assertEquals(section.buying_paused, wallet.buying_paused);
    assertEquals(section.express_wallets, wallet.express_wallets);
    assertEquals(section.guest_pay_window_minutes, wallet.guest_pay_window_minutes);
  }
});

// ── What a save writes ──────────────────────────────────────────────────────

Deno.test("money: a save leaves the blob's other keys as they were", async () => {
  const row: Row = {
    money_config: { buying_paused: true, sending_live: true, settle_rows: 20, settle_give_up_ticks: 12, express_wallets: ["apple_pay"] },
    updated_at: stamp(0),
    updated_by: null,
  };
  const res = await save(fakeAdmin(row), {
    // sending_live and settle_rows are not this section's: ignored.
    config: { guest_grace_seconds: 30, waiter_grace_seconds: 20, sending_live: false, settle_rows: 1 },
    expectedUpdatedAt: stamp(0),
  });
  assertEquals(res.status, 200);
  assertEquals(row.money_config, {
    buying_paused: true,
    sending_live: true,
    settle_rows: 20,
    settle_give_up_ticks: 12,
    express_wallets: ["apple_pay"],
    guest_grace_seconds: 30,
    waiter_grace_seconds: 20,
  });
  assertEquals(row.updated_by, USER);
  const payload = await res.json();
  assertEquals(payload.config, {
    buying_paused: true,
    guest_pay_window_minutes: 5,
    express_wallets: ["apple_pay"],
    guest_grace_seconds: 30,
    waiter_grace_seconds: 20,
    closure_report_guests: 3,
    closure_report_days: 30,
  });
  assertEquals(payload.updatedAt, stamp(1));
});

Deno.test("money: a refused save writes nothing", async () => {
  const row: Row = { money_config: { buying_paused: true }, updated_at: stamp(0), updated_by: null };
  for (const config of [{ guest_pay_window_minutes: 121 }, { express_wallets: ["paypal"] }, { waiter_grace_seconds: -1 }, "x"]) {
    const res = await save(fakeAdmin(row), { config, expectedUpdatedAt: stamp(0) });
    assertEquals(res.status, 400);
    assertEquals((await res.json()).ok, false);
  }
  assertEquals(row, { money_config: { buying_paused: true }, updated_at: stamp(0), updated_by: null });
});

// ── Two saves at once ───────────────────────────────────────────────────────

Deno.test("money: a save that lands between another's read and write is not overwritten", async () => {
  const row: Row = { money_config: { buying_paused: false }, updated_at: stamp(0), updated_by: null };
  // The racing save: someone pauses buying after this handler read the blob
  // and before it wrote. Without the condition on updated_at the handler
  // would write its stale copy back and un-pause buying.
  let raced = false;
  const admin = fakeAdmin(row, {
    beforeWrite: () => {
      if (raced) return;
      raced = true;
      row.money_config = { buying_paused: true };
      row.updated_at = stamp(59);
    },
  });
  const res = await save(admin, { config: { guest_pay_window_minutes: 30 }, expectedUpdatedAt: stamp(0) });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "config_conflict");
  assertEquals(row.money_config, { buying_paused: true }, "the racing save was overwritten");
  // The retry, from the reloaded page, reads the new blob and keeps the pause.
  const retry = await save(admin, { config: { guest_pay_window_minutes: 30 }, expectedUpdatedAt: stamp(59) });
  assertEquals(retry.status, 200);
  assertEquals(row.money_config, { buying_paused: true, guest_pay_window_minutes: 30 });
});

Deno.test("money: two saves fired together, one lands and one is told to reload", async () => {
  const row: Row = { money_config: { sending_live: true }, updated_at: stamp(0), updated_by: null };
  const admin = fakeAdmin(row);
  const [a, b] = await Promise.all([
    save(admin, { config: { buying_paused: true }, expectedUpdatedAt: stamp(0) }),
    save(admin, { config: { guest_grace_seconds: 30 }, expectedUpdatedAt: stamp(0) }),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  const stored = row.money_config as Row;
  assertEquals(stored.sending_live, true);
  // Exactly one of the two keys landed; neither save erased the other's by
  // writing a stale blob over it.
  assertEquals(Number("buying_paused" in stored) + Number("guest_grace_seconds" in stored), 1);
});

Deno.test("money: a stale page's expectedUpdatedAt is refused, a fresh one lands", async () => {
  const row: Row = { money_config: null, updated_at: stamp(0), updated_by: null };
  const admin = fakeAdmin(row);
  const first = await save(admin, { config: { buying_paused: true }, expectedUpdatedAt: stamp(0) });
  assertEquals(first.status, 200);
  const stale = await save(admin, { config: { buying_paused: false }, expectedUpdatedAt: stamp(0) });
  assertEquals(stale.status, 409);
  assertEquals((row.money_config as Row).buying_paused, true);
  const fresh = await save(admin, { config: { buying_paused: false }, expectedUpdatedAt: (await first.json()).updatedAt });
  assertEquals(fresh.status, 200);
  assertEquals((row.money_config as Row).buying_paused, false);
  const bad = await save(admin, { config: {}, expectedUpdatedAt: 12 });
  assertEquals(bad.status, 400);
});

Deno.test("money: a save with no expectedUpdatedAt is 409 stamp-required and writes nothing (MESITA-5979)", async () => {
  const row: Row = { money_config: { buying_paused: true }, updated_at: stamp(0), updated_by: null };
  for (const missing of [{}, { expectedUpdatedAt: null }, { expectedUpdatedAt: "" }]) {
    const res = await save(fakeAdmin(row), { config: { buying_paused: false }, ...missing });
    assertEquals(res.status, 409, JSON.stringify(missing));
    const body = await res.json();
    assertEquals(body.code, "config_conflict");
    assertStringIncludes(body.error, "expectedUpdatedAt is required");
  }
  assertEquals(row, { money_config: { buying_paused: true }, updated_at: stamp(0), updated_by: null });
});

// ── MESITA-5614: the grace floor and the three numbers it stands on ─────────

Deno.test("money: the grace floor is the stamp throttle plus two bill polls, and each is the number its source holds", async () => {
  assertEquals(GRACE_FLOOR_SECONDS, SEEN_STAMP_SECONDS + 2 * BILL_POLL_SECONDS);
  assertEquals(GRACE_SECONDS.min, GRACE_FLOOR_SECONDS);
  // The defaults are on it or above it (MESITA-5823: the waiter's 15 is the floor).
  assertEquals(Math.min(GUEST_GONE_SECONDS, GONE_SECONDS) >= GRACE_FLOOR_SECONDS, true);
  // A side that misses one heartbeat is never gone: its stamp is at most the
  // throttle old, plus the heartbeat it missed, plus the one that is late.
  assertEquals(SEEN_STAMP_SECONDS + BILL_POLL_SECONDS < Math.min(GUEST_GONE_SECONDS, GONE_SECONDS), true);

  const repo = new URL("../../../../../", import.meta.url);
  // The reads, in every screen that stamps a side. A new interval there moves
  // the floor here. The heartbeats (MESITA-5780, MESITA-5812) and the polls.
  const reads: Array<[string, RegExp]> = [
    ["apps/mobile/shared/src/features/pay/bill-offer.ts", /export const POLL_MS = ([\d_]+);/],
    ["apps/mobile/shared/src/features/pay/screens/code-screen.tsx", /const BILL_READ_MS = ([\d_]+);/],
    ["apps/web-service/src/lib/bill-live.ts", /export const LISTEN_READ_MS = ([\d_]+);/],
  ];
  for (const [path, re] of reads) {
    const m = (await Deno.readTextFile(new URL(path, repo))).match(re);
    assertEquals(m && Number(m[1].replaceAll("_", "")), BILL_POLL_SECONDS * 1000, `${path}: the read is not BILL_POLL_SECONDS`);
  }
  // The Pay Bill screens' one timed read with a live bill (MESITA-5824: no
  // fast loop is left, so this read is each side's heartbeat). Slower than
  // BILL_POLL_SECONDS and a quiet side outlives the floor.
  for (const [path, name] of [
    ["apps/web-service/src/lib/bill-live.ts", "LISTEN_READ_MS"],
    ["apps/mobile/shared/src/features/pay/screens/code-screen.tsx", "BILL_READ_MS"],
  ]) {
    const m = (await Deno.readTextFile(new URL(path, repo))).match(new RegExp(`const ${name} = ([\\d_]+);`));
    assert(m !== null, `${path}: ${name} not found`);
    assert(Number(m[1].replaceAll("_", "")) <= BILL_POLL_SECONDS * 1000, `${path}: ${name} is slower than BILL_POLL_SECONDS`);
  }
  // The throttle, in the newest migration that defines pay_bill_seen.
  const dir = new URL("supabase/supabase/migrations/", repo);
  const names = [...Deno.readDirSync(dir)].map((e) => e.name).filter((n) => n.endsWith(".sql")).sort().reverse();
  let seen = "";
  for (const name of names) {
    const sql = await Deno.readTextFile(new URL(name, dir));
    const at = sql.lastIndexOf("create or replace function public.pay_bill_seen(");
    if (at < 0) continue;
    seen = sql.slice(at, sql.indexOf("end $$;", at));
    break;
  }
  const throttles = [...seen.matchAll(/_seen_at <=? p_now - interval '(\d+) seconds'/g)].map((m) => Number(m[1]));
  assertEquals(throttles, [SEEN_STAMP_SECONDS, SEEN_STAMP_SECONDS], "pay_bill_seen's stamp throttle is not SEEN_STAMP_SECONDS");
});
