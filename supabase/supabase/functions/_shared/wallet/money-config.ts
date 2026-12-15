// The money section of app_config (MESITA-3303): buying_paused, the kill
// switch for every voucher sale, and sending_live (MESITA-3292), the switch
// that lets guests send credit to a friend in live mode once the lawyer
// answers (MESITA-3274). Read through the app_config door (write-config.ts);
// the admin console writes it (W3, MESITA-3307) with the settle cron's
// bounds beside it.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAppConfig } from "../admin/write-config.ts";
import { CHECKOUT_COPY_DEFAULTS, type CheckoutCopy, checkoutCopyFrom } from "./checkout-copy.ts";

/** MESITA-4384: the wallets express pay may offer (Apple Pay, Google Pay). */
export type ExpressWallet = "apple_pay" | "google_pay";
export const EXPRESS_WALLETS: readonly ExpressWallet[] = ["apple_pay", "google_pay"];

export type MoneyConfig = {
  buying_paused: boolean;
  sending_live: boolean;
  /** MESITA-4384: the express-pay kill switch. Absent reads both wallets;
   *  [] turns express off; a list narrows it. Unknown names are dropped. */
  express_wallets: ExpressWallet[];
  /** MESITA-5659: the minutes a guest has to pay for a voucher (5-120;
   *  absent or bad reads 5; production stores 10 since its migration). Read
   *  once when a purchase opens (voucher-buy.ts) and kept on its rows
   *  (wallet_purchases.pay_window_minutes), so a save moves only the
   *  purchases opened after it; the settle paths read the row
   *  (purchasePayWindowMs), and wallet_place_outstanding holds the place's
   *  room for that window plus 20 minutes. */
  guest_pay_window_minutes: number;
  /** MESITA-5548: Mesita's fee is taken at the voucher charge (Stripe's
   *  application fee). Off unless exactly `true`; fee.ts holds the rule.
   *  Switching it on waits for the Stripe Mexico platform (MESITA-5077) and
   *  is Pato's. */
  collect_fee: boolean;
  /** MESITA-5600: the no-refund statement and the invoice line on Buy
   *  Credits, in English and Spanish. A line never saved reads its default
   *  (checkout-copy.ts). */
  checkout_copy: CheckoutCopy;
};

/** What an absent or bad key reads. Five came from the pay ticket this key
 *  first named (MESITA-4618); the ticket has its own ten-minute clock now
 *  (MESITA-5236) and the key is the voucher purchase's window (MESITA-5659). */
export const GUEST_PAY_WINDOW_DEFAULT = 5;

export function guestPayWindowFrom(raw: unknown): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 5 && raw <= 120 ? raw : GUEST_PAY_WINDOW_DEFAULT;
}

// ── The Pay Bill grace seconds (MESITA-5715) ────────────────────────────────
// How long a side of a live ticket may be silent before the ticket ends as
// that side leaving. Two keys of money_config, saved on Admin › Offers
// (config-section-money.ts) and OBEYED by _shared/bills/pay-bill-quiet.ts,
// pay-bill-end.ts and pay-bill-sweep.ts: the
// polls (pay_bill_seen's p_gone_seconds), the "Closes in about m:ss" line on
// both screens and the settle cron's silent sweep all read payBillGraceFrom.

/** A dropped handshake (MESITA-5230). Pato, 2026-11-29: "if someone
 *  disconnects during handshake, then terminate ticket, send notification, is
 *  okay". Since both screens read the bill every 5 s next to its Realtime
 *  topic (the heartbeat: MESITA-5780 for the guest, MESITA-5812 for the
 *  waiter), Pato, 2026-12-04 (Genesis E3/E5): "30 seconds for the guest and 15
 *  for the waiter" (MESITA-5823). A one-second drop cancels nothing. The
 *  default while no waiter_grace_seconds is saved. */
export const GONE_SECONDS = 15;
/** THE GUEST GETS MORE SLACK (Pato, MESITA-5271: "if the guest disconnects be
 *  more tolerant than if the waiter disconnects"): a guest looks for cash,
 *  takes a call, loses signal at the table; a waiter is working the ticket.
 *  A silent waiter ends it in 15 seconds, a silent guest in 30 (MESITA-5823).
 *  The default while no guest_grace_seconds is saved. */
export const GUEST_GONE_SECONDS = 30;

/** THE GRACE FLOOR AND WHAT IT STANDS ON (MESITA-5614, MESITA-5823). A side
 *  is "silent" by the age of its last stamp, and a side that reads on time can
 *  still carry an old one:
 *
 *    BILL_POLL_SECONDS   the heartbeat: the slowest bill read a screen keeps
 *                        while it is open, 5,000 ms: BILL_READ_MS in
 *                        apps/mobile/.../pay/screens/code-screen.tsx
 *                        (the guest), LISTEN_READ_MS in apps/web-service/src/
 *                        lib/bill-live.ts (the waiter), and POLL_MS in the
 *                        phone's bill-offer.ts
 *    SEEN_STAMP_SECONDS  pay_bill_seen writes one stamp per side every five
 *                        seconds at most, so a stamp is up to this old before
 *                        the next read may refresh it
 *
 *  The floor is the stamp's throttle plus TWO heartbeats: one heartbeat may be
 *  late or lost and the ticket still stands. A number below it would end the
 *  ticket of a side that never left. Move a heartbeat or the throttle and move
 *  these with it: config-section-money.test.ts reads every source and fails
 *  on a drift. */
export const BILL_POLL_SECONDS = 5;
export const SEEN_STAMP_SECONDS = 5;
export const GRACE_FLOOR_SECONDS = SEEN_STAMP_SECONDS + 2 * BILL_POLL_SECONDS;
/** Under the floor a late poll ends a live ticket; over ten minutes outlives
 *  most pay windows. */
export const GRACE_SECONDS = { min: GRACE_FLOOR_SECONDS, max: 600 } as const;

/** THE LOCK ALLOWANCE (MESITA-5940). The screens read only while they are on
 *  screen; when one leaves it with a live bill (the phone locks, the guest
 *  opens another app) it sends one away read, and pay_bill_away excuses that
 *  side's silence until now + AWAY_SECONDS. Its grace then runs from there: a
 *  locked waiter's phone ends the ticket after 45 + 15 = 60 s, a guest's after
 *  45 + 30 = 75 s. A phone that dies without an away read has only its grace.
 *  pay_bill_away refuses more than 120. */
export const AWAY_SECONDS = 45;

/** The two tolerances, each named for the side that went SILENT. */
export type PayBillGrace = {
  /** How long a silent guest is tolerated (guest_grace_seconds). */
  guest_seconds: number;
  /** How long a silent waiter is tolerated (waiter_grace_seconds). */
  waiter_seconds: number;
};

export const PAY_BILL_GRACE_DEFAULT: PayBillGrace = { guest_seconds: GUEST_GONE_SECONDS, waiter_seconds: GONE_SECONDS };

/** One stored grace as the checkout obeys it and the console shows it. A
 *  whole number of seconds inside the range is itself; one from 1 up to the
 *  floor reads AS THE FLOOR (a save refuses it, MESITA-5614, so this is only
 *  an older blob, or one written by hand: it must never end a live ticket
 *  early); anything else (absent, not a whole number, zero or less, over the
 *  ceiling) reads the default. Pure. */
function graceSecondsFrom(raw: unknown, fallback: number): number {
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > GRACE_SECONDS.max) return fallback;
  return Math.max(raw, GRACE_SECONDS.min);
}

/** The two grace numbers of a stored money_config blob. Pure. */
export function payBillGraceFrom(raw: unknown): PayBillGrace {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    guest_seconds: graceSecondsFrom(o.guest_grace_seconds, GUEST_GONE_SECONDS),
    waiter_seconds: graceSecondsFrom(o.waiter_grace_seconds, GONE_SECONDS),
  };
}

/** The grace a request runs on: read once per request and handed down, never
 *  cached in the module (a save on the card is obeyed by the next poll). A
 *  read failure reads the defaults, the longer tolerance: a broken config
 *  must not end a live ticket. */
export async function readPayBillGrace(admin: SupabaseClient): Promise<PayBillGrace> {
  const res = await readAppConfig(admin, "money_config", "money_config_read");
  if (!res.ok) {
    console.error("[money-config] grace read failed; reading the default Pay Bill grace seconds");
    return { ...PAY_BILL_GRACE_DEFAULT };
  }
  return payBillGraceFrom(res.row?.money_config);
}

export function expressWalletsFrom(raw: unknown): ExpressWallet[] {
  if (!Array.isArray(raw)) return [...EXPRESS_WALLETS];
  return EXPRESS_WALLETS.filter((w) => raw.includes(w));
}

export function moneyConfigFrom(raw: unknown): MoneyConfig {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    buying_paused: o.buying_paused === true,
    sending_live: o.sending_live === true,
    express_wallets: expressWalletsFrom(o.express_wallets),
    guest_pay_window_minutes: guestPayWindowFrom(o.guest_pay_window_minutes),
    collect_fee: o.collect_fee === true,
    checkout_copy: checkoutCopyFrom(o.checkout_copy),
  };
}

/** A read failure reads as not paused (a broken config must not stop every
 *  sale), as not sending live (a
 *  money move the lawyer has not cleared stays off when in doubt) and as not
 *  collecting the fee (today's charge). The checkout copy reads its
 *  defaults: the page always has the two lines to print. */
export async function readMoneyConfig(admin: SupabaseClient): Promise<MoneyConfig> {
  const res = await readAppConfig(admin, "money_config", "money_config_read");
  if (!res.ok) {
    console.error("[money-config] read failed; reading as not paused, not sending live, express off");
    // Express is new money surface: off when in doubt (the card path stays).
    return { buying_paused: false, sending_live: false, express_wallets: [], guest_pay_window_minutes: GUEST_PAY_WINDOW_DEFAULT, collect_fee: false, checkout_copy: structuredClone(CHECKOUT_COPY_DEFAULTS) };
  }
  return moneyConfigFrom(res.row?.money_config);
}

/** MESITA-5670: the no-refunds line for what a place pays Mesita (adding a
 *  place, Premier), both languages, as consumer-place-create-get and
 *  consumer-premier-refill-get answer it. Never fails: with nothing stored,
 *  or when the read fails, it is the default (readMoneyConfig). */
export async function readPlaceNoRefund(admin: SupabaseClient): Promise<CheckoutCopy["place_no_refund"]> {
  return (await readMoneyConfig(admin)).checkout_copy.place_no_refund;
}

/** Sending credit is on in test mode always; in live mode only once
 *  sending_live is set (MESITA-3292). */
export function sendingOn(config: MoneyConfig, livemode: boolean): boolean {
  return !livemode || config.sending_live;
}
