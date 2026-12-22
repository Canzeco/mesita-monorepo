// _shared/admin/config-section-money.ts — the `money` section (MESITA-5556).
//
// Seven keys of app_config.money_config, edited from the admin console:
//
//   buying_paused             the kill switch on every voucher sale
//   guest_pay_window_minutes  the minutes a guest has to pay for a voucher (5-120)
//   express_wallets           the wallets express pay may offer
//   guest_grace_seconds       how long a silent GUEST is tolerated mid-ticket
//   waiter_grace_seconds      how long a silent WAITER is tolerated
//   closure_report_guests     MESITA-7658: distinct guests whose reports put a
//                             place over the threshold on Approvals › Signals (1-50)
//   closure_report_days       the days those reports are counted over (1-365)
//
// The two closure keys are read in the database, by
// internal.place_signal_threshold, with the same defaults (3 and 30).
//
// Two different things, one section: the pay window is the voucher
// purchase's clock (MESITA-5659: read when a purchase opens, kept on its
// rows, _shared/wallet/purchase-pi.ts purchasePayWindowMs);
// the two grace keys are the disconnect tolerance (Genesis E3). The grace
// keys are ENFORCED (MESITA-5715): _shared/bills/pay-bill-quiet.ts,
// pay-bill-end.ts and pay-bill-sweep.ts take both from payBillGraceFrom in
// _shared/wallet/money-config.ts, the same reader this
// section shows them through, so the number on the card is the number the
// next read and the next sweep obey. Until someone saves another value they
// read the defaults, 30 and 15 (MESITA-5823); a value already saved is kept.
//
// money_config holds more than these five (sending_live, the settle cron's
// bounds), so the WRITE is a per-key merge that REFUSES rather than coerces:
// only the keys sent change, every other key in the blob stays as stored, and
// a value out of range is a 400, never quietly the default. A key this
// section does not own is ignored, sent or not.
//
// The merge is read, then write, and the write is conditional on the
// `expectedUpdatedAt` the page loaded, which the save must carry: none is 409
// `stampRequired()` (MESITA-5979), a stale one 409 `config_conflict`, and
// nothing is written. Two saves that race cannot drop each other's key; the
// loser reloads. A sent stamp that is not a timestamp is 400 (MESITA-5631).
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
// previewed or signed (credit-lines-catalog.ts, credit-line-send.ts) and when a
// reservation call is costed (reservations/call-cost.ts). On a day none of
// those ran, the card shows the last stored rate under its own date.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord, isIntIn } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { fxStore, fxSupported, normRate, rate4 } from "../business/fx.ts";
import { FLAG_NAMES, FLAGS, flagsFrom } from "../core/flags.ts";
import { BASKET_MAX_QTY } from "../wallet/voucher-basket.ts";
import { VOUCHER_CURRENCY_LIST } from "../wallet/money.ts";
import {
  BILL_POLL_SECONDS,
  EXPRESS_WALLETS,
  type ExpressWallet,
  expressWalletsFrom,
  GRACE_SECONDS,
  guestPayWindowFrom,
  payBillGraceFrom,
  SEEN_STAMP_SECONDS,
} from "../wallet/money-config.ts";
import { readAppConfig, requireExpectedUpdatedAt, writeAppConfig } from "./write-config.ts";
import {
  appConfigMissing,
  type ConfigSection,
  type SectionWriteContext,
} from "./config-section-base.ts";

type MoneySection = {
  buying_paused: boolean;
  guest_pay_window_minutes: number;
  express_wallets: ExpressWallet[];
  guest_grace_seconds: number;
  waiter_grace_seconds: number;
  closure_report_guests: number;
  closure_report_days: number;
};

/** MESITA-7658: how many distinct guests' reports, over how many days, put a
 *  place over the threshold. internal.place_signal_threshold reads the same
 *  keys with the same defaults and bounds. */
export const CLOSURE_REPORT_GUESTS = { min: 1, max: 50, unset: 3 } as const;
export const CLOSURE_REPORT_DAYS = { min: 1, max: 365, unset: 30 } as const;
const closureFrom = (raw: unknown, r: { min: number; max: number; unset: number }) => (isIntIn(raw, r) ? raw as number : r.unset);

/** The pay window's range, the one guestPayWindowFrom reads by. */
export const PAY_WINDOW_MINUTES = { min: 5, max: 120 } as const;
/** The grace floor and its range (MESITA-5614) live beside the reader that
 *  obeys them, in _shared/wallet/money-config.ts; exported here as before. */
export { BILL_POLL_SECONDS, GRACE_FLOOR_SECONDS, GRACE_SECONDS, SEEN_STAMP_SECONDS } from "../wallet/money-config.ts";

/** Why the grace cannot go lower (MESITA-5614, MESITA-5823): said with every
 *  refused grace, so the console names the floor and what it stands on. */
const GRACE_FLOOR_SENTENCE =
  `${GRACE_SECONDS.min} seconds is the floor, the ${SEEN_STAMP_SECONDS} s stamp plus two ${BILL_POLL_SECONDS} s heartbeats; ` +
  "a shorter grace would end the checkout of a phone that never left";

/** The ranges a save is refused by, sent with every answer so the console
 *  shows these numbers and holds no copy of them. */
export const MONEY_LIMITS = {
  guest_pay_window_minutes: PAY_WINDOW_MINUTES,
  guest_grace_seconds: GRACE_SECONDS,
  waiter_grace_seconds: GRACE_SECONDS,
  closure_report_guests: { min: CLOSURE_REPORT_GUESTS.min, max: CLOSURE_REPORT_GUESTS.max },
  closure_report_days: { min: CLOSURE_REPORT_DAYS.min, max: CLOSURE_REPORT_DAYS.max },
} as const;

/** The newest stored USD → `quote` rate as the card shows it: 4 decimals and
 *  the ECB day it was published, which may be before today. `rate: null`
 *  carries the reason there is none to show. */
export type MoneyFxRow =
  | { quote: string; rate: string; rate_date: string }
  | { quote: string; rate: null; rate_date: null; error: string };

type MoneyFxReader = (admin: SupabaseClient) => Promise<MoneyFxRow[]>;

const FX_UNREADABLE = "Exchange rate unavailable, try again later";
export const FX_NONE_STORED = "No exchange rate stored yet. One is stored when a place opens the balance limit request.";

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

/** The stored blob as the console renders it. Absent or bad keys read their
 *  defaults: not paused, 5 minutes, both wallets, 30 and 15 seconds. The
 *  grace keys are read by the checkout's own reader (MESITA-5715), so the
 *  card never shows a number the checkout does not obey. */
export function moneySectionFrom(raw: unknown): MoneySection {
  const o = asRecord(raw);
  const grace = payBillGraceFrom(o);
  return {
    buying_paused: o.buying_paused === true,
    guest_pay_window_minutes: guestPayWindowFrom(o.guest_pay_window_minutes),
    express_wallets: expressWalletsFrom(o.express_wallets),
    guest_grace_seconds: grace.guest_seconds,
    waiter_grace_seconds: grace.waiter_seconds,
    closure_report_guests: closureFrom(o.closure_report_guests, CLOSURE_REPORT_GUESTS),
    closure_report_days: closureFrom(o.closure_report_days, CLOSURE_REPORT_DAYS),
  };
}

type MoneyChanges =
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
        error: `${key} must be an integer ${GRACE_SECONDS.min}-${GRACE_SECONDS.max}: ${GRACE_FLOOR_SENTENCE}`,
      };
    }
    changes[key] = v;
  }
  for (const [key, range] of [["closure_report_guests", CLOSURE_REPORT_GUESTS], ["closure_report_days", CLOSURE_REPORT_DAYS]] as const) {
    if (!has(key)) continue;
    const v = o[key];
    if (!isIntIn(v, range)) return { ok: false, error: `${key} must be an integer ${range.min}-${range.max}` };
    changes[key] = v;
  }
  return { ok: true, changes };
}

/** What the console shows and cannot change (MESITA-7322): the money
 *  switches that move only by a migration, the two purchase caps, and how
 *  many guests asked to hear when Bids opens. Every piece is read on its own
 *  and a piece that cannot be read is null: the status never fails the read
 *  of the section. */
export type MoneyStatus = {
  /** money_config.collect_fee: whether a charge carries Mesita's fee. */
  collect_fee: boolean;
  /** money_config.sending_live: whether live credit can be gifted. */
  gifts_live: boolean;
  /** money_config.gift_dispute_window_days as wallet_send_credit reads it:
   *  the days bought credit waits before it can be gifted; unset means 90. */
  gift_wait_days: number;
  /** The most of one voucher a single payment takes. */
  basket_max: number;
  /** guest_credit_limit per voucher currency, in cents: the most credit one
   *  guest may hold at one place. Null when it could not be read. */
  guest_credit_limit: { currency: string; cents: number }[] | null;
  /** Every feature flag with its state, in name order. */
  flags: { name: string; about: string; on: boolean }[];
};

const GIFT_WAIT_DAYS_UNSET = 90;

export async function readMoneyStatus(admin: SupabaseClient, money: unknown, flags: unknown): Promise<MoneyStatus> {
  const o = asRecord(money);
  const wait = o.gift_dispute_window_days;
  const states = flagsFrom(flags);
  let guestLimit: MoneyStatus["guest_credit_limit"] = null;
  try {
    const rows = await Promise.all(VOUCHER_CURRENCY_LIST.map(async (c) => {
      const { data, error } = await admin.rpc("guest_credit_limit", { p_currency: c.code });
      if (error) throw new Error(error.message);
      const cents = Number(data);
      return Number.isSafeInteger(cents) && cents > 0 ? [{ currency: c.code.toUpperCase(), cents }] : [];
    }));
    guestLimit = rows.flat();
  } catch {
    guestLimit = null;
  }
  return {
    collect_fee: o.collect_fee === true,
    gifts_live: o.sending_live === true,
    gift_wait_days: typeof wait === "number" && Number.isInteger(wait) && wait >= 0 ? wait : GIFT_WAIT_DAYS_UNSET,
    basket_max: BASKET_MAX_QTY,
    guest_credit_limit: guestLimit,
    flags: FLAG_NAMES.map((name) => ({ name, about: FLAGS[name].about, on: states[name] })),
  };
}

export async function readMoneySection(
  admin: SupabaseClient,
  section: ConfigSection,
  readFx: MoneyFxReader = readMoneyFx,
): Promise<Response> {
  const res = await readAppConfig(
    admin,
    `${section.column}, feature_flags, updated_at`,
    section.readError ?? `${section.column}_read`,
  );
  if (!res.ok) return res.response;
  if (!res.row) return appConfigMissing();
  return jsonOk({
    config: moneySectionFrom(res.row[section.column]),
    updatedAt: res.row.updated_at,
    limits: MONEY_LIMITS,
    fx: await readFx(admin),
    status: await readMoneyStatus(admin, res.row[section.column], res.row.feature_flags),
  });
}

export async function writeMoneySection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = requireExpectedUpdatedAt(ctx.body.expectedUpdatedAt);
  if (!expected.ok) return expected.response;
  const checked = validateMoneyChanges(ctx.body.config);
  if (!checked.ok) return jsonError(checked.error, 400);

  const cur = await readAppConfig(ctx.admin, section.column, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();

  // Every stored key stays (sending_live, the settle bounds); only the sent
  // keys are laid over.
  const next = { ...asRecord(cur.row[section.column]), ...checked.changes };
  const saved = await writeAppConfig(
    ctx.admin,
    { [section.column]: next, updated_by: ctx.userId },
    `${section.column}, updated_at`,
    `${section.column}_update`,
    { expectedUpdatedAt: expected.stamp },
  );
  if (!saved.ok) return saved.response;
  return jsonOk({
    config: moneySectionFrom(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
    limits: MONEY_LIMITS,
  });
}
