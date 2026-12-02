import { assertEquals } from "jsr:@std/assert@1";
import { expectedRateDate, type FxRow, type FxStore, localCents, normRate, parseFrankfurter, usdRate } from "./fx.ts";

function memStore(rows: FxRow[] = []): FxStore & { rows: FxRow[]; inserts: number } {
  const s = {
    rows: [...rows],
    inserts: 0,
    latest(quote: string) {
      const r = s.rows.filter((x) => x.quote === quote).sort((a, b) => b.rate_date.localeCompare(a.rate_date))[0];
      return Promise.resolve(r ?? null);
    },
    insert(row: { rate_date: string; quote: string; rate: string; source: "ecb" }) {
      s.inserts++;
      if (!s.rows.some((x) => x.rate_date === row.rate_date && x.quote === row.quote)) {
        s.rows.push({ ...row, fetched_at: "2026-12-02T18:00:00Z" });
      }
      return Promise.resolve();
    },
  };
  return s;
}

function fetcher(body: unknown, status = 200): typeof fetch & { calls: number } {
  const f = (() => {
    f.calls++;
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as unknown as typeof fetch & { calls: number };
  f.calls = 0;
  return f;
}

const WED_EVENING = new Date("2026-12-02T18:00:00Z");
const SAT = new Date("2026-12-05T12:00:00Z");

Deno.test("fx: USD is the identity rate, no fetch", async () => {
  const f = fetcher({});
  const r = await usdRate(memStore(), "usd", { now: WED_EVENING, fetcher: f });
  assertEquals(r, { ok: true, quote: "USD", rate: "1.00000000", rate_date: "2026-12-02", source: "identity" });
  assertEquals(f.calls, 0);
});

Deno.test("fx: a currency outside the list is currency_unsupported", async () => {
  const r = await usdRate(memStore(), "COP", { now: WED_EVENING, fetcher: fetcher({}) });
  assertEquals(r.ok ? null : r.code, "currency_unsupported");
  const jpy = await usdRate(memStore(), "JPY", { now: WED_EVENING, fetcher: fetcher({}) });
  assertEquals(jpy.ok ? null : jpy.code, "currency_unsupported", "zero-decimal currencies are left out");
});

Deno.test("fx: a stored rate of the expected day is a hit, no fetch", async () => {
  const store = memStore([{ rate_date: "2026-12-02", quote: "MXN", rate: "18.12340000", source: "ecb" }]);
  const f = fetcher({});
  const r = await usdRate(store, "MXN", { now: WED_EVENING, fetcher: f });
  assertEquals(r, { ok: true, quote: "MXN", rate: "18.12340000", rate_date: "2026-12-02", source: "ecb" });
  assertEquals(f.calls, 0);
});

Deno.test("fx: a stale stored rate fetches, stores and answers the new one", async () => {
  const store = memStore([{ rate_date: "2026-12-01", quote: "MXN", rate: "18.00000000", source: "ecb", fetched_at: "2026-12-01T17:00:00Z" }]);
  const f = fetcher({ amount: 1, base: "USD", date: "2026-12-02", rates: { MXN: 18.2 } });
  const r = await usdRate(store, "MXN", { now: WED_EVENING, fetcher: f });
  assertEquals(f.calls, 1);
  assertEquals(r, { ok: true, quote: "MXN", rate: "18.20000000", rate_date: "2026-12-02", source: "ecb" });
  assertEquals(store.rows.length, 2);
});

Deno.test("fx: on a weekend Friday's rate is reused without a fetch", async () => {
  assertEquals(expectedRateDate(SAT), "2026-12-04");
  const store = memStore([{ rate_date: "2026-12-04", quote: "EUR", rate: "0.95000000", source: "ecb" }]);
  const f = fetcher({});
  const r = await usdRate(store, "EUR", { now: SAT, fetcher: f });
  assertEquals(r.ok && r.rate_date, "2026-12-04");
  assertEquals(f.calls, 0);
});

Deno.test("fx: before the ECB publishes, yesterday's rate is the expected one", () => {
  assertEquals(expectedRateDate(new Date("2026-12-02T08:00:00Z")), "2026-12-01");
  assertEquals(expectedRateDate(new Date("2026-12-07T08:00:00Z")), "2026-12-04", "Monday morning expects Friday");
});

Deno.test("fx: a failed fetch is fx_unavailable with retry_after_s, and nothing is stored", async () => {
  const store = memStore();
  const r = await usdRate(store, "MXN", { now: WED_EVENING, fetcher: fetcher({ message: "down" }, 502) });
  assertEquals(r.ok ? null : [r.code, r.status, typeof r.retry_after_s], ["fx_unavailable", 503, "number"]);
  assertEquals(store.inserts, 0);
  const thrown = await usdRate(store, "MXN", {
    now: WED_EVENING,
    fetcher: (() => Promise.reject(new Error("network"))) as unknown as typeof fetch,
  });
  assertEquals(thrown.ok ? null : thrown.code, "fx_unavailable");
});

Deno.test("fx: a bad rate is refused: wrong base, zero, non-number, another currency, a 20 % move", async () => {
  for (const body of [
    { base: "EUR", date: "2026-12-02", rates: { MXN: 18 } },
    { base: "USD", date: "2026-12-02", rates: { MXN: 0 } },
    { base: "USD", date: "2026-12-02", rates: { MXN: "18" } },
    { base: "USD", date: "2026-12-02", rates: { CAD: 1.4 } },
  ]) {
    const r = await usdRate(memStore(), "MXN", { now: WED_EVENING, fetcher: fetcher(body) });
    assertEquals(r.ok ? null : r.code, "fx_unavailable", JSON.stringify(body));
  }
  const store = memStore([{ rate_date: "2026-12-01", quote: "MXN", rate: "18.00000000", source: "ecb" }]);
  const moved = await usdRate(store, "MXN", { now: WED_EVENING, fetcher: fetcher({ base: "USD", date: "2026-12-02", rates: { MXN: 21.7 } }) });
  assertEquals(moved.ok ? null : moved.code, "fx_unavailable");
  assertEquals(store.inserts, 0);
});

Deno.test("fx: a newest rate older than 5 days is fx_stale", async () => {
  const store = memStore([{ rate_date: "2026-11-20", quote: "MXN", rate: "18.00000000", source: "ecb" }]);
  const r = await usdRate(store, "MXN", { now: WED_EVENING, fetcher: fetcher({ base: "USD", date: "2026-11-20", rates: { MXN: 18 } }) });
  assertEquals(r.ok ? null : r.code, "fx_stale");
});

Deno.test("fx: local cents round half up in exact arithmetic", () => {
  assertEquals(localCents(100_000, "18.00000000"), 1_800_000);
  assertEquals(localCents(100_000, "18.12345678"), 1_812_346);
  assertEquals(localCents(10_000_000, "0.00000005"), 1, "0.5 rounds up");
  assertEquals(localCents(10_000_000, "0.00000004"), 0, "0.4 rounds down");
  assertEquals(localCents(10_000_000, "1.00000000"), 10_000_000);
  assertEquals(normRate(18.123456789), "18.12345679");
  assertEquals(normRate(Number.NaN), null);
  assertEquals(parseFrankfurter({ base: "USD", date: "2026-12-02", rates: { MXN: 18.2 } }, "MXN"), { rate: "18.20000000", rate_date: "2026-12-02" });
});
