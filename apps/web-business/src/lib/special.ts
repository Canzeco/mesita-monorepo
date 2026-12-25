// Special vouchers as Business reads them (MESITA-7726): the `special` block
// of business-payments-get (_shared/business/payments-special.ts). The server
// sends it only to a client that asks (`special: true`) while the Special
// gate is on; absent, this reads null and no page draws anything Special.
// Display only: every amount, share and count is the server's. Nothing here
// adds, divides or applies a rate.
import { type CreditDecision, type CreditLineCatalog, type CreditLineView, readCreditDecision, readCreditLineCatalog, readCreditLines } from "@/lib/credit-lines";

export type SpecialVoucherKey = "special_small" | "special_big";
/** Whether a Mesita Capital purchase is open at the place, by the best one it has. */
export type SpecialAdvanceState = "selling" | "sold_out" | "paused" | "none";
/** Why nothing Special sells whatever the advances say, the server's reason.
 *  `other` is also any reason this build does not know. */
export type SpecialStopped = "owner" | "guarantor" | "closing" | "no_capacity" | "stripe" | "mesita" | "vouchers_off" | "other";

/** One Special voucher. `your_share_cents` and `mesita_share_cents` are how
 *  one sale divides; `left_count` is how many more can sell, null when the
 *  server could not count. */
export type SpecialOffer = {
  voucher: SpecialVoucherKey;
  price_cents: number;
  bonus_cents: number;
  credit_cents: number;
  your_share_cents: number;
  mesita_share_cents: number;
  left_count: number | null;
};

export type SpecialPayments = {
  /** Mesita Capital and what is in use of it; null when unread, and while an
   *  open Mesita Capital purchase was paid to another owner. */
  capacity: SpecialCapacity | null;
  /** Set only then (MESITA-7792): the limit, and what is in use without what
   *  that purchase can still sell. Never a whole figure. */
  capacity_partial: SpecialCapacity | null;
  lines: CreditLineView[];
  /** The request box for Mesita Capital, with its own terms. */
  catalog: CreditLineCatalog | null;
  /** Mesita's newest unread decision on a Mesita Capital request. */
  decision: CreditDecision | null;
  advance: SpecialAdvanceState;
  stopped: SpecialStopped | null;
  offers: SpecialOffer[];
};

const KEYS: readonly SpecialVoucherKey[] = ["special_small", "special_big"];
const ADVANCE: readonly SpecialAdvanceState[] = ["selling", "sold_out", "paused", "none"];
const STOPPED_WHY: Record<SpecialStopped, string> = {
  owner: "offers.specialStoppedOwner",
  guarantor: "offers.specialStoppedGuarantor",
  closing: "offers.specialStoppedClosing",
  no_capacity: "offers.specialStoppedCapacity",
  stripe: "offers.specialStoppedStripe",
  mesita: "offers.specialStoppedMesita",
  vouchers_off: "offers.specialStoppedVouchersOff",
  other: "offers.specialStoppedOther",
};

const cents = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

type SpecialCapacity = { limit_cents: number; used_cents: number; currency: string };

function readCapacity(v: unknown): SpecialCapacity | null {
  const cap = (v ?? null) as Record<string, unknown> | null;
  return cap && cents(cap.limit_cents) && cents(cap.used_cents)
    ? { limit_cents: cap.limit_cents, used_cents: cap.used_cents, currency: typeof cap.currency === "string" ? cap.currency.toUpperCase() : "MXN" }
    : null;
}

/** The limit the Mesita Capital row reads: the whole figure's, or the partial
 *  one's while a purchase paid to another owner is open. Null: unread. */
export function specialLimit(special: Pick<SpecialPayments, "capacity" | "capacity_partial">): { limit_cents: number; outstanding_cents: number; fee_bps: null } | null {
  const cap = special.capacity ?? special.capacity_partial;
  return cap ? { limit_cents: cap.limit_cents, outstanding_cents: cap.used_cents, fee_bps: null } : null;
}

/** An unknown reason is still a reason: it never reads as null. */
const readStopped = (v: unknown): SpecialStopped | null => (typeof v !== "string" || !v ? null : Object.keys(STOPPED_WHY).includes(v) ? (v as SpecialStopped) : "other");

function readOffer(v: unknown): SpecialOffer | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!KEYS.includes(o.voucher as SpecialVoucherKey)) return null;
  if (!cents(o.price_cents) || !cents(o.bonus_cents) || !cents(o.credit_cents) || !cents(o.your_share_cents) || !cents(o.mesita_share_cents)) return null;
  // Two shares that do not add up to the price are no shares: the row is not drawn half right.
  if (o.your_share_cents + o.mesita_share_cents !== o.price_cents) return null;
  return {
    voucher: o.voucher as SpecialVoucherKey,
    price_cents: o.price_cents,
    bonus_cents: o.bonus_cents,
    credit_cents: o.credit_cents,
    your_share_cents: o.your_share_cents,
    mesita_share_cents: o.mesita_share_cents,
    left_count: cents(o.left_count) ? o.left_count : null,
  };
}

/** The server's `special`, or null when it sent none: the gate is off, an
 *  older server, or a shape this build cannot read. */
export function readSpecialPayments(v: unknown): SpecialPayments | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    capacity: readCapacity(o.capacity),
    capacity_partial: readCapacity(o.capacity_partial),
    lines: readCreditLines(o.lines) ?? [],
    catalog: readCreditLineCatalog(o.catalog),
    decision: readCreditDecision(o.decision),
    advance: ADVANCE.includes(o.advance as SpecialAdvanceState) ? (o.advance as SpecialAdvanceState) : "none",
    stopped: readStopped(o.stopped),
    offers: (Array.isArray(o.offers) ? o.offers : []).map(readOffer).filter((x): x is SpecialOffer => x !== null),
  };
}

/** A Special row's pill on Sell, and the line under its explanation.
 *  `count` is set only when the pill is "N left". Pure. */
export function specialRowStatus(advance: SpecialAdvanceState, stopped: SpecialStopped | null, left: number | null): { pill: "left" | "sold_out" | "paused" | "none"; count: number | null; why: string } {
  if (advance === "none") return { pill: "none", count: null, why: "offers.specialNoneWhy" };
  if (stopped) return { pill: stopped === "mesita" ? "paused" : "none", count: null, why: STOPPED_WHY[stopped] };
  if (advance === "paused") return { pill: "paused", count: null, why: "offers.specialPausedWhy" };
  if (advance === "sold_out" || left === 0) return { pill: "sold_out", count: null, why: "offers.specialSoldOutWhy" };
  // An unread count still sells: the row says so without a number.
  if (left === null) return { pill: "left", count: null, why: "offers.specialSellingWhy" };
  return { pill: "left", count: left, why: "offers.specialLeftWhy" };
}
