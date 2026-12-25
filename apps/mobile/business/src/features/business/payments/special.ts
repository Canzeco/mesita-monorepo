import { moneyLabel } from "@/generated/shared/lib/money";

import type { CreditDecision } from "../access/api";
import type { BusinessT } from "../access/words";
import { readCreditLineCatalog, readCreditLines, type CreditLineCatalog, type CreditLineView } from "./credit";
import type { SwitchRow } from "./switches-list";

// SPECIAL VOUCHERS AS BUSINESS READS THEM (MESITA-7726): a cited port of
// web-business lib/special.ts and payments/special-rows.ts. The `special`
// block of business-payments-get, sent only to a client that asks
// (`special: true`) while the Special gate is on; absent, this reads null and
// no screen draws anything Special. Display only: every amount, share and
// count is the server's. Nothing here adds, divides or applies a rate.

type SpecialVoucherKey = "special_small" | "special_big";
/** Whether a Mesita Capital purchase is open at the place, by the best one it has. */
type SpecialAdvanceState = "selling" | "sold_out" | "paused" | "none";
/** Why nothing Special sells whatever the advances say, the server's reason.
 *  `other` is also any reason this build does not know. */
type SpecialStopped = "owner" | "guarantor" | "closing" | "no_capacity" | "stripe" | "mesita" | "vouchers_off" | "other";

/** One Special voucher: how one sale divides, and how many more can sell
 *  (null when the server could not count). */
type SpecialOffer = {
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
  // Two shares that do not add up to the price are no shares: never shown half right.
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

function readDecision(v: unknown): CreditDecision | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.line_id !== "string" || (o.decision !== "approved" && o.decision !== "rejected") || typeof o.local_cents !== "number" || typeof o.currency !== "string") return null;
  return {
    lineId: o.line_id,
    decision: o.decision,
    usdCents: typeof o.usd_cents === "number" ? o.usd_cents : null,
    localCents: o.local_cents,
    currency: o.currency.toUpperCase(),
    note: typeof o.note === "string" && o.note.trim() ? o.note : null,
  };
}

/** The server's `special`, or null when it sent none. */
export function readSpecialPayments(v: unknown): SpecialPayments | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return {
    capacity: readCapacity(o.capacity),
    capacity_partial: readCapacity(o.capacity_partial),
    lines: readCreditLines(o.lines),
    catalog: readCreditLineCatalog(o.catalog),
    decision: readDecision(o.decision),
    advance: ADVANCE.includes(o.advance as SpecialAdvanceState) ? (o.advance as SpecialAdvanceState) : "none",
    stopped: readStopped(o.stopped),
    offers: (Array.isArray(o.offers) ? o.offers : []).map(readOffer).filter((x): x is SpecialOffer => x !== null),
  };
}

/** A Special row's pill on Sell, and the line under its explanation. */
function specialRowStatus(advance: SpecialAdvanceState, stopped: SpecialStopped | null, left: number | null): { pill: "left" | "sold_out" | "paused" | "none"; count: number | null; why: string } {
  if (advance === "none") return { pill: "none", count: null, why: "offers.specialNoneWhy" };
  if (stopped) return { pill: stopped === "mesita" ? "paused" : "none", count: null, why: STOPPED_WHY[stopped] };
  if (advance === "paused") return { pill: "paused", count: null, why: "offers.specialPausedWhy" };
  if (advance === "sold_out" || left === 0) return { pill: "sold_out", count: null, why: "offers.specialSoldOutWhy" };
  if (left === null) return { pill: "left", count: null, why: "offers.specialSellingWhy" };
  return { pill: "left", count: left, why: "offers.specialLeftWhy" };
}

/** The Special rows of Sell: one per Special voucher the server sent, while
 *  the place has a Mesita Capital purchase or live Mesita Capital. No switch. [] with
 *  the Special gate off. */
export function specialSwitchRows(special: SpecialPayments | null, currency: string, t: BusinessT): SwitchRow[] {
  if (!special || (special.advance === "none" && !special.lines.some((l) => l.state === "live"))) return [];
  return special.offers.map((o): SwitchRow => {
    const status = specialRowStatus(special.advance, special.stopped, o.left_count);
    const label =
      status.pill === "left"
        ? status.count === null ? t("offers.specialSelling") : t("offers.specialLeft", { count: status.count })
        : t(status.pill === "sold_out" ? "offers.specialSoldOut" : status.pill === "paused" ? "offers.paused" : "offers.specialNone");
    return {
      key: o.voucher,
      kind: "voucher",
      name: t(o.voucher === "special_small" ? "commerce.label.voucherSpecialSmall" : "commerce.label.voucherSpecialBig"),
      bonus: null,
      // With no Mesita Capital purchase, Mesita has paid nothing yet: the row never says it has.
      explanation: t(special.advance === "none" ? "offers.specialExplainNoAdvance" : "offers.specialExplain", {
        pays: moneyLabel(o.price_cents, currency),
        gets: moneyLabel(o.credit_cents, currency),
        yours: moneyLabel(o.your_share_cents, currency),
        mesita: moneyLabel(o.mesita_share_cents, currency),
      }),
      note: t(status.why),
      status: label,
      statusTone: status.pill === "left" ? "stock" : status.pill === "paused" ? "paused" : "stopped",
      noFee: true,
      feeBps: null,
      on: status.pill === "left",
      locked: true,
    };
  });
}
