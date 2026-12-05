// _shared/admin/config-section-money.ts — the `money` section (MESITA-5556).
//
// Five keys of app_config.money_config, edited from the admin console:
//
//   buying_paused             the kill switch on every voucher sale
//   guest_pay_window_minutes  how long a guest pay ticket stays live (5-120)
//   express_wallets           the wallets express pay may offer
//   guest_grace_seconds       how long a silent GUEST is tolerated mid-ticket
//   waiter_grace_seconds      how long a silent WAITER is tolerated
//
// Two different things, one section: the pay window is the ticket's clock;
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
// other's key; the loser gets 409 `config_conflict` and reloads.
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { asRecord } from "../core/config-coerce.ts";
import { jsonError, jsonOk } from "../core/http.ts";
import { GONE_SECONDS, GUEST_GONE_SECONDS } from "../bills/pay-bill.ts";
import {
  EXPRESS_WALLETS,
  type ExpressWallet,
  expressWalletsFrom,
  guestPayWindowFrom,
} from "../wallet/money-config.ts";
import { readAppConfig, writeAppConfig } from "./write-config.ts";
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
/** A grace under 5 seconds would end a ticket between two polls; over ten
 *  minutes outlives most pay windows. */
export const GRACE_SECONDS = { min: 5, max: 600 } as const;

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
  });
}

export async function writeMoneySection(
  ctx: SectionWriteContext,
  section: ConfigSection,
): Promise<Response> {
  const expected = ctx.body.expectedUpdatedAt;
  if (expected !== undefined && expected !== null && typeof expected !== "string") {
    return jsonError("expectedUpdatedAt must be the updatedAt string the page loaded", 400);
  }
  const checked = validateMoneyChanges(ctx.body.config);
  if (!checked.ok) return jsonError(checked.error, 400);

  const cur = await readAppConfig(ctx.admin, `${section.column}, updated_at`, `${section.column}_read`);
  if (!cur.ok) return cur.response;
  if (!cur.row) return appConfigMissing();
  const readAt = cur.row.updated_at;
  if (typeof expected !== "string" && typeof readAt !== "string") {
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
    { expectedUpdatedAt: typeof expected === "string" ? expected : readAt as string },
  );
  if (!saved.ok) return saved.response;
  return jsonOk({
    config: moneySectionFrom(saved.row[section.column]),
    updatedAt: saved.row.updated_at,
  });
}
