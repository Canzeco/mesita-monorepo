// The `money` section as Admin › Offers holds it (MESITA-5556, MESITA-5595):
// the seven keys, what a save sends, and what the server's answer is read
// into. Pure, so the save's payload is pinned by a test: a save of live
// config sends the keys that changed and nothing else.
//
// The rules stay on the server. `limits` are the ranges it refuses by and
// `fx` the rates it read; this file only reads them, it holds no copy.

export type ExpressWallet = "apple_pay" | "google_pay";

export type MoneyConfig = {
  buying_paused: boolean;
  /** How long a guest pay ticket stays live, in minutes. */
  guest_pay_window_minutes: number;
  express_wallets: ExpressWallet[];
  /** How long a silent guest is tolerated mid-ticket, in seconds. */
  guest_grace_seconds: number;
  /** How long a silent waiter is tolerated mid-ticket, in seconds. */
  waiter_grace_seconds: number;
  /** MESITA-7658: distinct guests whose reports put a place over the threshold. */
  closure_report_guests: number;
  /** The days those reports are counted over. */
  closure_report_days: number;
};

/** The section's keys. A save's payload is built from this list, so a
 *  misspelt key (which the server ignores and answers 200) cannot be sent:
 *  the type refuses a name that is not a key, and one that is missing. */
export const MONEY_KEYS = [
  "buying_paused",
  "guest_pay_window_minutes",
  "express_wallets",
  "guest_grace_seconds",
  "waiter_grace_seconds",
  "closure_report_guests",
  "closure_report_days",
] as const satisfies readonly (keyof MoneyConfig)[];
type Missing = Exclude<keyof MoneyConfig, (typeof MONEY_KEYS)[number]>;
const _everyKeyListed: Missing extends never ? true : never = true;
void _everyKeyListed;

export const EXPRESS_WALLETS: readonly { key: ExpressWallet; name: string }[] = [
  { key: "apple_pay", name: "Apple Pay" },
  { key: "google_pay", name: "Google Pay" },
];

/** The three numbers and the range the server refuses each by. */
const MONEY_NUMBER_KEYS = [
  "guest_pay_window_minutes",
  "guest_grace_seconds",
  "waiter_grace_seconds",
  "closure_report_guests",
  "closure_report_days",
] as const;
export type MoneyNumberKey = (typeof MONEY_NUMBER_KEYS)[number];
type MoneyRange = { min: number; max: number };
export type MoneyLimits = Record<MoneyNumberKey, MoneyRange>;

/** The newest stored USD → `quote` rate, 4 decimals, with the ECB day it was
 *  published. The read never asks the provider (MESITA-5657), so that day
 *  may be before today. */
export type MoneyFxRow =
  | { quote: string; rate: string; rate_date: string }
  | { quote: string; rate: null; rate_date: null; error: string };

/** A list here is the wallets, and the wallets are a set: the order they are
 *  stored in changes nothing checkout offers. `[google, apple]` stored is
 *  `[apple, google]` on the page: not dirty, and not a conflict on the
 *  re-read (MESITA-5657). */
const sameValue = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? a.every((v) => b.includes(v)) && b.every((v) => a.includes(v)) : a === b;

/** The keys whose value differs from what is stored: what a save sends. */
export function moneyChanges(draft: MoneyConfig, saved: MoneyConfig): Partial<MoneyConfig> {
  const out: Partial<MoneyConfig> = {};
  for (const k of MONEY_KEYS) {
    if (!sameValue(draft[k], saved[k])) Object.assign(out, { [k]: draft[k] });
  }
  return out;
}

/** Only the section's own keys of whatever was passed, in the list's order. */
export function moneyPayload(changes: Partial<MoneyConfig>): Partial<MoneyConfig> {
  const out: Partial<MoneyConfig> = {};
  for (const k of MONEY_KEYS) {
    if (Object.hasOwn(changes, k) && changes[k] !== undefined) Object.assign(out, { [k]: changes[k] });
  }
  return out;
}

/** True when none of `keys` moved between what the page loaded and what is
 *  stored now: a 409 from someone else's save of other keys, or of another
 *  config section (`updated_at` is the whole row's), is then safe to retry. */
export function untouchedSince(keys: readonly string[], loaded: Partial<MoneyConfig>, fresh: MoneyConfig): boolean {
  return MONEY_KEYS.filter((k) => keys.includes(k)).every((k) => Object.hasOwn(loaded, k) && sameValue(loaded[k], fresh[k]));
}

const isRange = (v: unknown): v is MoneyRange => {
  if (!v || typeof v !== "object") return false;
  const { min, max } = v as { min?: unknown; max?: unknown };
  return Number.isInteger(min) && Number.isInteger(max) && (min as number) <= (max as number);
};

/** The server's ranges; null from a server that sent none (an older build),
 *  so the numbers stay read-only rather than edited against a guess. */
export function readMoneyLimits(v: unknown): MoneyLimits | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const out = {} as MoneyLimits;
  for (const k of MONEY_NUMBER_KEYS) {
    const r = o[k];
    if (!isRange(r)) return null;
    out[k] = { min: r.min, max: r.max };
  }
  return out;
}

/** The server's rates; null when it sent no list (an older build). */
export function readMoneyFx(v: unknown): MoneyFxRow[] | null {
  if (!Array.isArray(v)) return null;
  return v.flatMap((row): MoneyFxRow[] => {
    if (!row || typeof row !== "object") return [];
    const r = row as Record<string, unknown>;
    if (typeof r.quote !== "string") return [];
    if (typeof r.rate === "string" && typeof r.rate_date === "string") {
      return [{ quote: r.quote, rate: r.rate, rate_date: r.rate_date }];
    }
    return [{ quote: r.quote, rate: null, rate_date: null, error: typeof r.error === "string" ? r.error : "Exchange rate unavailable" }];
  });
}

/** The read-only status the money section answers (MESITA-7322): switches a
 *  migration moves, the purchase caps, the feature flags. */
export type MoneyStatus = {
  collect_fee: boolean;
  gifts_live: boolean;
  gift_wait_days: number;
  basket_max: number;
  guest_credit_limit: { currency: string; cents: number }[] | null;
  flags: { name: string; about: string; on: boolean }[];
};

/** The server's status; null when it sent none (an older build) or a shape
 *  this page cannot read, so the card says so and never shows a guess. */
export function readMoneyStatus(v: unknown): MoneyStatus | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.collect_fee !== "boolean" || typeof o.gifts_live !== "boolean") return null;
  if (typeof o.gift_wait_days !== "number" || typeof o.basket_max !== "number" || !Array.isArray(o.flags)) return null;
  const limit = Array.isArray(o.guest_credit_limit)
    ? o.guest_credit_limit.flatMap((row) => {
        const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
        return typeof r.currency === "string" && typeof r.cents === "number" ? [{ currency: r.currency, cents: r.cents }] : [];
      })
    : null;
  return {
    collect_fee: o.collect_fee,
    gifts_live: o.gifts_live,
    gift_wait_days: o.gift_wait_days,
    basket_max: o.basket_max,
    guest_credit_limit: limit,
    flags: o.flags.flatMap((row) => {
      const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
      return typeof r.name === "string" ? [{ name: r.name, about: typeof r.about === "string" ? r.about : "", on: r.on === true }] : [];
    }),
  };
}
