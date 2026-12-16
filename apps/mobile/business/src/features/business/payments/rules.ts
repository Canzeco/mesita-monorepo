import { EdgeError } from "@/lib/edge";

import type { PaymentAccount, PaymentSettings, PlacePayments } from "./api";

// THE MONEY DECISIONS ON PAYMENTS, ported from web-business
// lib/offers-switch.ts and lib/offers-state.ts (MESITA-6029, MESITA-5605),
// so the phone saves a switch and marks cash exactly as the web does. Tested
// as functions (rules.test.ts), never as the screen's source.

/** The three vouchers, each its own key (Welcome gone for the MVP). */
// Two packs since MESITA-6667: Small and Big. Medium (`voucher_1000`) is off sale.
export const OFFER_KEYS = ["voucher_200", "voucher_5000"] as const;
export type OfferKey = (typeof OFFER_KEYS)[number];

/** Pay Bill's stored key (renaming it resets live config). */
export const PAY_BILL_KEY = "cash_payments" as const;
/** Mesita Payments (MESITA-6656): the guest pays the bill by card through
 *  Mesita; the place pays only Stripe's fee. The key is never renamed. */
export const CARDS_KEY = "pay_cards" as const;
export type SwitchKey = OfferKey | typeof PAY_BILL_KEY | typeof CARDS_KEY;

/** The package Mesita ships, in basis points, when the server sent none. */
export const PACKAGE_SEED = { returning_bps: 500, small_bonus_bps: 1000, medium_bonus_bps: 2000, big_bonus_bps: 2000 } as const;

/** A failed call: the server's sentence, and its code only when it is a
 *  refusal (a no, not an unknown outcome). */
export type Failed = { ok: false; error: string; code?: string | null };

/** Any thrown error as a Failed: a refusal keeps its code; no answer, an
 *  unreadable one or a server error leaves the outcome unknown. */
export function failed(err: unknown): Failed {
  if (err instanceof EdgeError) return { ok: false, error: err.message, code: err.kind === "refusal" ? err.code : null };
  return { ok: false, error: err instanceof Error ? err.message : "Something went wrong.", code: null };
}

/** A promise as the Result the rules read. */
export async function attempt<T>(p: Promise<T>): Promise<{ ok: true; data: T } | Failed> {
  try {
    return { ok: true, data: await p };
  } catch (err) {
    return failed(err);
  }
}

/** A refusal is the server's answer (it holds a code other than internal). */
export const refused = (r: { code?: string | null }): boolean => !!r.code && r.code !== "internal";

export type SwitchOutcome = { ok: true; settings: PaymentSettings } | { ok: true; settings: null } | { ok: false; error: string };

/** Saves one switch: at most two calls to `save`, and the second only after
 *  a read that shows the switch not yet where it was asked to be. A refusal
 *  stops; an unknown outcome never turns the switch back by assumption. */
export async function saveSwitch(
  key: string,
  enabled: boolean,
  save: () => Promise<{ ok: true; data: PaymentSettings } | Failed>,
  read: () => Promise<{ settings: PaymentSettings } | null>,
): Promise<SwitchOutcome> {
  for (let tries = 0; tries < 2; tries++) {
    const r = await save();
    if (r.ok) return { ok: true, settings: r.data };
    if (refused(r)) return { ok: false, error: r.error };
    const now = await read();
    if (now && (now.settings as Record<string, unknown>)[key] === enabled) return { ok: true, settings: null };
    if (tries === 1 || !now) return { ok: false, error: r.error };
  }
  return { ok: false, error: "" };
}

/** After a Received tap: drop the row on the server's yes; a changed amount
 *  reads the list again and keeps the row; anything else says why. */
export function afterReceive(r: { ok: true } | Failed): { drop: boolean; refetch: boolean; error: "amount_changed" | string | null } {
  if (r.ok) return { drop: true, refetch: false, error: null };
  if (r.code === "amount_changed") return { drop: false, refetch: true, error: "amount_changed" };
  return { drop: false, refetch: false, error: r.error };
}

/** The Stripe account takes cards in the server's mode. */
export function stripeTakesCards(p: { account: Pick<PaymentAccount, "charges_enabled" | "livemode">; testMode: boolean }): boolean {
  return p.account.charges_enabled && p.account.livemode === !p.testMode;
}

/** Pay Bill: Mesita's `admin_pay_off` sits above the owner's switch. */
export function payBillSwitch(settings: PaymentSettings): { on: boolean; byMesita: boolean } {
  const byMesita = settings.admin_pay_off === true;
  return { on: !byMesita && settings[PAY_BILL_KEY] === true, byMesita };
}

/** Why vouchers that are on are not for sale, as the paused banner reads it. */
export function pausedWhy(p: Pick<PlacePayments, "onSale" | "paused" | "creditLimit">, saleRule: boolean): "no_line" | "limit" | "guarantor" | "paused" | "stripe" | null {
  const limit = p.creditLimit;
  const atLimit = p.paused === "limit" || (p.paused === undefined && !!limit && limit.limit_cents !== null && limit.outstanding_cents >= limit.limit_cents);
  const onSale = p.onSale ?? (saleRule && !atLimit);
  if (onSale) return null;
  if (p.paused === "no_line") return "no_line";
  if (atLimit) return "limit";
  if (p.paused === "guarantor") return "guarantor";
  if (p.paused === "paused") return "paused";
  return "stripe";
}
