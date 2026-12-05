// _shared/admin/config-section-money.ts — the `money` section (MESITA-5556).
//
// Five keys of app_config.money_config, edited from the admin console:
//
//   buying_paused             the kill switch on every voucher sale
//   guest_pay_window_minutes  the minutes a guest has to pay for a voucher (5-120)
//   express_wallets           the wallets express pay may offer
//   guest_grace_seconds       how long a silent GUEST is tolerated mid-ticket
//   waiter_grace_seconds      how long a silent WAITER is tolerated
//
// Two different things, one section: the pay window is the voucher
// purchase's clock (MESITA-5659: read when a purchase opens, kept on its
// rows, _shared/wallet/purchase-pi.ts purchasePayWindowMs);
// the two grace keys are the disconnect tolerance (Genesis E3). The grace
// keys read today's constants in _shared/bills/pay-bill.ts (180 and 60) until
// someone saves another value. They are STORED here, not yet enforced:
// pay-bill.ts still reads its constants until its own issue lands.
//
// money_config holds more than these five (sending_live, the settle cron's
// bounds), so the WRITE is a per-key merge that REFUSES rather than coerces:
// only the keys sent change, every other key in the blob stays as stored, and
// a value out of range is a 400, never quietly the default. A key this
// section does not own is ignored, sent or not.
//
// The merge is read, then write, so the write is always conditional on the
// row's updated_at: the page's `expectedUpdatedAt` when it sends one, else
// the stamp this handler just read. Two saves that race cannot drop each
// other's key; the loser gets 409 `config_conflict` and reloads. A sent stamp
// that is not a timestamp is 400 (MESITA-5631).
//
// MESITA-5595, for the card on Admin › Offers: every answer carries `limits`,
// the ranges the validator below refuses by, so the screen prints the
// server's numbers and never a copy; the READ also carries `fx`, the USD →
// local rate of each voucher currency with its ECB date. A rate that cannot
// be read is a row with `rate: null` and the reason; it never fails the read
// of the section.
//
// THE READ ONLY READS (MESITA-5657). `fx` is the newest row fx_daily_rates
// already holds, through fxStore().latest: no call to the rate provider and
// no insert, whatever the day. admin-config-get is a get door, and the
// switches on the card (the buying pause among them) must not wait on a
// provider they have nothing to do with. The one writer of fx_daily_rates
// stays usdRate() in _shared/business/fx.ts, run when a credit line is
// previewed or signed (credit-lines.ts, credit-line-send.ts) and when a
// reservation call is costed (reservations/call-cost.ts). On a day none of
// those ran, the card shows the last stored rate under its own date.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { GONE_SECONDS, GUEST_GONE_SECONDS } from "../bills/pay-bill.ts";
import { fxStore, fxSupported, normRate, rate4 } from "../business/fx.ts";
import { VOUCHER_CURRENCY_LIST } from "../wallet/money.ts";
import {
  EXPRESS_WALLETS,
  type ExpressWallet,
  expressWalletsFrom,
  guestPayWindowFrom,
} from "../wallet/money-config.ts";
import { readAppConfig, readExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";

export type MoneySection = {
  buying_paused: boolean;
  guest_pay_window_minutes: number;
  express_wallets: ExpressWallet[];
  guest_grace_seconds: number;
  waiter_grace_seconds: number;
};

/** The pay window's range, the one guestPayWindowFrom reads by. */
export const PAY_WINDOW_MINUTES = { min: 5, max: 120 } as const;
/** THE GRACE FLOOR AND WHAT IT STANDS ON (MESITA-5614). A side is "silent"
 *  by the age of its last stamp, and a side that is polling on time can still
 *  carry an old one:
 *
 *    BILL_POLL_SECONDS   the slowest bill poll a phone runs: POLL_MS, 5,000 ms,
 *                        in apps/web-consumer/src/lib/bill-offer.ts and
 *                        apps/mobile-consumer/src/features/pay/bill-offer.ts
 *    SEEN_STAMP_SECONDS  pay_bill_seen writes one stamp per side every ten
 *                        seconds at most, so a stamp is up to this old before
 *                        the next poll may refresh it
 *
 *  The floor is the stamp's throttle plus TWO polls: one poll may be late or
 *  lost and the ticket still stands. A number below it would end the ticket of
 *  a guest who never left. Move a poll or the throttle and move these with it:
 *  config-section-money.test.ts reads all three sources and fails on a drift. */
export const BILL_POLL_SECONDS = 5;
export const SEEN_STAMP_SECONDS = 10;
export const GRACE_FLOOR_SECONDS = SEEN_STAMP_SECONDS + 2 * BILL_POLL_SECONDS;
/** Under the floor a late poll ends a live ticket; over ten minutes outlives
 *  most pay windows. */
export const GRACE_SECONDS = { min: GRACE_FLOOR_SECONDS, max: 600 } as const;

/** The ranges a save is refused by, sent with every answer so the console
 *  shows these numbers and holds no copy of them. */
export const MONEY_LIMITS = {
  guest_pay_window_minutes: PAY_WINDOW_MINUTES,
  guest_grace_seconds: GRACE_SECONDS,
  waiter_grace_seconds: GRACE_SECONDS,
} as const;

/** The newest stored USD → `quote` rate as the card shows it: 4 decimals and
 *  the ECB day it was published, which may be before today. `rate: null`
 *  carries the reason there is none to show. */
export type MoneyFxRow =
  | { quote: string; rate: string; rate_date: string }
  | { quote: string; rate: null; rate_date: null; error: string };

export type MoneyFxReader = (admin: SupabaseClient) => Promise<MoneyFxRow[]>;

const FX_UNREADABLE = "Exchange rate unavailable, try again later";
export const FX_NONE_STORED = "No exchange rate stored yet. One is stored when a credit line is previewed or signed.";

/** One row per voucher currency other than the dollar itself: the newest
 *  stored rate, read and nothing else. Never fetches, never writes, never
 *  throws (MESITA-5657). */
export const readMoneyFx: MoneyFxReader = (admin) => {
  const quotes = VOUCHER_CURRENCY_LIST.map((c) => c.code.toUpperCase())
    .filter((c) => c !== "USD" && fxSupported(c));
  const { latest } = fxStore(admin);
  return Promise.all(quotes.map(async (quote): Promise<MoneyFxRow> => {
    try {
      const row = await latest(quote);
      if (!row) return { quote, rate: null, rate_date: null, error: FX_NONE_STORED };
      const rate = normRate(row.rate);
      if (!rate) return { quote, rate: null, rate_date: null, error: FX_UNREADABLE };
      return { quote, rate: rate4(rate), rate_date: row.rate_date };
    } catch {
      return { quote, rate: null, rate_date: null, error: FX_UNREADABLE };
    }
  }));
};

function graceFrom(raw: unknown, fallback: number): number {
  return isIntIn(raw, GRACE_SECONDS) ? raw : fallback;
}

function isIntIn(v: unknown, range: { min: number; max: number }): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= range.min && v <= range.max;
}

/** The stored blob as the console renders it. Absent or bad keys read their
 *  defaults: not paused, 5 minutes, both wallets, 180 and 60 seconds. */
export function moneySectionFrom(raw: unknown): MoneySection {
  const o = asRecord(raw);
  return {
    buying_paused: o.buying_paused === true,
    guest_pay_window_minutes: guestPayWindowFrom(o.guest_pay_window_minutes),
    express_wallets: expressWalletsFrom(o.express_wallets),
    guest_grace_seconds: graceFrom(o.guest_grace_seconds, GUEST_GONE_SECONDS),
    waiter_grace_seconds: graceFrom(o.waiter_grace_seconds, GONE_SECONDS),
  };
}

export type MoneyChanges =
  | { ok: true; changes: Partial<MoneySection> }
  | { ok: false; error: string };

/** The keys a save sent, checked. Pure. Refuses, never coerces. */
export function validateMoneyChanges(sent: unknown): MoneyChanges {
  if (!sent || typeof sent !== "object" || Array.isArray(sent)) {
    return { ok: false, error: "config must be an object of money keys" };
  }
  const o = sent as Record<string, unknown>;
  const has = (k: string) => Object.hasOwn(o, k);
  const changes: Partial<MoneySection> = {};

  if (has("buying_paused")) {
    if (typeof o.buying_paused !== "boolean") {
      return { ok: false, error: "buying_paused must be true or false" };
    }
    changes.buying_paused = o.buying_paused;
  }
  if (has("guest_pay_window_minutes")) {
    if (!isIntIn(o.guest_pay_window_minutes, PAY_WINDOW_MINUTES)) {
      return {
        ok: false,
        error: `guest_pay_window_minutes must be an integer ${PAY_WINDOW_MINUTES.min}-${PAY_WINDOW_MINUTES.max}`,
      };
    }
    changes.guest_pay_window_minutes = o.guest_pay_window_minutes;
  }
  if (has("express_wallets")) {
    const list = o.express_wallets;
    const known: readonly unknown[] = EXPRESS_WALLETS;
    if (!Array.isArray(list) || !list.every((w) => known.includes(w))) {
      return {
        ok: false,
        error: `express_wallets must be a list of ${EXPRESS_WALLETS.join(", ")}`,
      };
    }
    // Canonical order, no repeats; [] is a real value: express off.
    changes.express_wallets = EXPRESS_WALLETS.filter((w) => list.includes(w));
  }
  for (const key of ["guest_grace_seconds", "waiter_grace_seconds"] as const) {
    if (!has(key)) continue;
    const v = o[key];
    if (!isIntIn(v, GRACE_SECONDS)) {
      return {
        ok: false,
        error: `${key} must be an integer ${GRACE_SECONDS.min}-${GRACE_SECONDS.max}`,
      };
    }
    changes[key] = v;
  }
  return { ok: true, changes };
}

export async function readMoneySection(
  admin: SupabaseClient,
  section: ConfigSection,
  readFx: MoneyFxReader = readMoneyFx,
): Promise<Response> {
  const res = await readAppConfig(
    admin,
    `${section.column}, updated_at`,
    section.readError ?? `${section.column}_read`,
  );
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  return jsonOk({
    config: moneySectionFrom(res.row[section.column]),
    updatedAt: res.row.updated_at,
    limits: MONEY_LIMITS,
    fx: await readFx(admin),
  });
}

export async function writeMoneySection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = readExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const checked = validateMoneyChanges(ctx.body.config);
  if (!checked.ok) return jsonError(checked.error, 400);

  const cur = await readAppConfig(ctx.admin, `${section.column}, updated_at`, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();
  const readAt = cur.row.updated_at;
  if (expected.stamp === null && typeof readAt !== "string") {
    return jsonError(`${section.column}_read: app_config has no updated_at`, 500);
  }

  // Every stored key stays (sending_live, the settle bounds); only the sent
  // keys are laid over.
  const next = { ...asRecord(cur.row[section.column]), ...checked.changes };
  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp ?? readAt as string },
  );
  if (!saved.ok) return saved.response;
  return jsonOk({
    config: moneySectionFrom(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
    limits: MONEY_LIMITS,
  });
}
