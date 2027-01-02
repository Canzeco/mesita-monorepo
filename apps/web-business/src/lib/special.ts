// MESITA CAPITAL AS BUSINESS READS IT (MESITA-7726): the `special`
// block of business-payments-get (_shared/business/payments-capital.ts), sent
// only to a client that asks (`special: true`) while the `mesita_capital` flag
// is on; absent, this reads null and nothing of Mesita Capital is drawn.
// Display only: every amount is the server's.
import { type CreditDecision, type CreditLineCatalog, type CreditLineView, readCreditDecision, readCreditLineCatalog, readCreditLines } from "@/lib/credit-lines";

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
  };
}
