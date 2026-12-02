// USD → local exchange rates for credit lines (MESITA-5409).
//
// One source: the ECB reference rates through Frankfurter (keyless), stored
// by ECB date in fx_daily_rates and never edited. A credit line freezes the
// rate it was signed at on its own row, so a stored rate only ever feeds a
// preview or a new signature.
//
// Never guesses. A failed fetch is fx_unavailable (503, retry_after_s, no side
// effects); a newest rate older than 5 days is fx_stale; a fetched rate that
// is not finite, not > 0, for another currency, or 20 %+ away from the last
// stored one is refused as fx_unavailable. Weekends and holidays reuse the
// last ECB day (Friday) without fetching again.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** USD plus the two-decimal currencies the ECB publishes against USD.
 *  Zero-decimal ones (JPY, HUF, ISK, KRW) and IDR are left out on purpose. */
export const FX_SUPPORTED: readonly string[] = [
  "USD", "AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP", "HKD", "ILS", "INR",
  "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "ZAR",
];

export const FX_STALE_DAYS = 5;
export const FX_MAX_MOVE = 0.2;
export const FX_RETRY_AFTER_S = 300;
/** The ECB publishes around 16:00 CET; before ~16 h after midnight UTC a
 *  weekday's own rate is not expected yet. */
const PUBLISH_LAG_MS = 16 * 3_600_000;
const FRANKFURTER = "https://api.frankfurter.dev/v1/latest";

export type FxSource = "ecb" | "identity";
export type FxRate = { ok: true; quote: string; rate: string; rate_date: string; source: FxSource };
export type FxError = {
  ok: false;
  code: "fx_unavailable" | "fx_stale" | "currency_unsupported";
  status: number;
  error: string;
  retry_after_s?: number;
};

export type FxRow = { rate_date: string; quote: string; rate: string | number; source: string; fetched_at?: string };

/** Where rates live; fx_daily_rates in production, a list in tests. */
export interface FxStore {
  latest(quote: string): Promise<FxRow | null>;
  /** on conflict (rate_date, quote) do nothing */
  insert(row: { rate_date: string; quote: string; rate: string; source: "ecb" }): Promise<void>;
}

export function fxSupported(currency: string): boolean {
  return FX_SUPPORTED.includes(currency.toUpperCase());
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** The newest ECB business day whose rate should be out by `now`. */
export function expectedRateDate(now: Date): string {
  const d = new Date(now.getTime() - PUBLISH_LAG_MS);
  const day = d.getUTCDay();
  const back = day === 0 ? 2 : day === 6 ? 1 : 0;
  return isoDate(new Date(d.getTime() - back * 86_400_000));
}

/** A rate as the 8-decimal string numeric(18,8) stores. */
export function normRate(rate: number | string): string | null {
  const n = typeof rate === "string" ? Number(rate) : rate;
  if (!Number.isFinite(n) || n <= 0) return null;
  const s = n.toFixed(8);
  return Number(s) > 0 ? s : null;
}

/** usd_cents × rate, rounded half up, in exact integer arithmetic. */
export function localCents(usdCents: number, rate: string): number {
  const [i, f = ""] = rate.split(".");
  const scaled = BigInt(i + f.padEnd(8, "0").slice(0, 8));
  return Number((BigInt(usdCents) * scaled + 50_000_000n) / 100_000_000n);
}

/** The rate to 4 decimals, as every screen shows it. */
export function rate4(rate: string): string {
  return Number(rate).toFixed(4);
}

const unavailable = (error: string): FxError => ({
  ok: false, code: "fx_unavailable", status: 503, error, retry_after_s: FX_RETRY_AFTER_S,
});

export function fxStore(admin: SupabaseClient): FxStore {
  return {
    async latest(quote) {
      const { data, error } = await admin.from("fx_daily_rates").select("rate_date, quote, rate, source, fetched_at")
        .eq("quote", quote).order("rate_date", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error(`fx_daily_rates: ${error.message}`);
      return (data ?? null) as FxRow | null;
    },
    async insert(row) {
      const { error } = await admin.from("fx_daily_rates")
        .upsert({ ...row, base: "USD" }, { onConflict: "rate_date,quote", ignoreDuplicates: true });
      if (error) throw new Error(`fx_daily_rates: ${error.message}`);
    },
  };
}

/** Frankfurter's answer for one quote, checked; null when unusable. */
export function parseFrankfurter(body: unknown, quote: string): { rate: string; rate_date: string } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { base?: unknown; date?: unknown; rates?: Record<string, unknown> };
  if (b.base !== "USD" || typeof b.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return null;
  const raw = b.rates?.[quote];
  if (typeof raw !== "number") return null;
  const rate = normRate(raw);
  return rate ? { rate, rate_date: b.date } : null;
}

/** Today's USD → quote rate. USD is 1 (identity). */
export async function usdRate(
  store: FxStore,
  currency: string,
  opts: { now?: Date; fetcher?: typeof fetch } = {},
): Promise<FxRate | FxError> {
  const quote = currency.toUpperCase();
  const now = opts.now ?? new Date();
  const today = isoDate(now);
  if (quote === "USD") return { ok: true, quote, rate: "1.00000000", rate_date: today, source: "identity" };
  if (!fxSupported(quote)) {
    return { ok: false, code: "currency_unsupported", status: 409, error: `Credit requests aren't available in ${quote} yet` };
  }

  let stored: FxRow | null;
  try {
    stored = await store.latest(quote);
  } catch (err) {
    console.error("[fx] read", JSON.stringify({ quote, error: err instanceof Error ? err.message : String(err) }));
    return unavailable("Exchange rate unavailable, try again later");
  }
  const expected = expectedRateDate(now);
  const fresh = stored && (stored.rate_date >= expected || (stored.fetched_at ?? "").slice(0, 10) === today);

  let row = stored;
  if (!fresh) {
    const fetcher = opts.fetcher ?? fetch;
    let parsed: { rate: string; rate_date: string } | null = null;
    try {
      const res = await fetcher(`${FRANKFURTER}?base=USD&symbols=${quote}`, { signal: AbortSignal.timeout(5_000) });
      if (!res.ok) {
        console.error("[fx] fetch", JSON.stringify({ quote, status: res.status, request_id: res.headers.get("x-request-id") }));
        return unavailable("Exchange rate unavailable, try again later");
      }
      parsed = parseFrankfurter(await res.json(), quote);
    } catch (err) {
      console.error("[fx] fetch", JSON.stringify({ quote, error: err instanceof Error ? err.message : String(err) }));
      return unavailable("Exchange rate unavailable, try again later");
    }
    if (!parsed) {
      console.error("[fx] bad_rate", JSON.stringify({ quote }));
      return unavailable("Exchange rate unavailable, try again later");
    }
    if (stored) {
      const move = Math.abs(Number(parsed.rate) / Number(stored.rate) - 1);
      if (!(move < FX_MAX_MOVE)) {
        console.error("[fx] rate_moved", JSON.stringify({ quote, from: String(stored.rate), to: parsed.rate }));
        return unavailable("Exchange rate unavailable, try again later");
      }
    }
    if (!stored || parsed.rate_date > stored.rate_date) {
      try {
        await store.insert({ rate_date: parsed.rate_date, quote, rate: parsed.rate, source: "ecb" });
        row = (await store.latest(quote)) ?? { ...parsed, quote, source: "ecb" };
      } catch (err) {
        console.error("[fx] write", JSON.stringify({ quote, error: err instanceof Error ? err.message : String(err) }));
        return unavailable("Exchange rate unavailable, try again later");
      }
    }
  }
  if (!row) return unavailable("Exchange rate unavailable, try again later");
  if (daysBetween(row.rate_date, today) > FX_STALE_DAYS) {
    return { ok: false, code: "fx_stale", status: 503, error: "The newest exchange rate is too old, try again later", retry_after_s: FX_RETRY_AFTER_S };
  }
  const rate = normRate(row.rate);
  if (!rate) return unavailable("Exchange rate unavailable, try again later");
  return { ok: true, quote, rate, rate_date: row.rate_date, source: "ecb" };
}
