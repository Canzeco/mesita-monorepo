// Approvals: what the page reads from a balance limit request, apart from how it draws it
// (split from CreditLinesClient.tsx, MESITA-7024). Pinned by
// credit-lines-model.test.ts.

import { formatDateTime, formatShortDate, money } from "@/lib/format";
import type { AdminCreditLine, CapacityKind, CreditSold } from "./actions";

/** The capacity a line is of (MESITA-7712). A row from a server older than
 *  kinds has none: standard. */
export const kindOf = (l: Pick<AdminCreditLine, "kind">): CapacityKind => (l.kind === "special" ? "special" : "standard");

/** What each kind is called on the page. */
export const KIND_NAME: Record<CapacityKind, { title: string; noun: string }> = {
  standard: { title: "Prepaid capacity", noun: "Prepaid capacity" },
  special: { title: "Future Sales capacity", noun: "Future Sales capacity" },
};

/** What a decision sends: the line, the action, the note, and the kind of the
 *  list it was made on, never the row's own (the server refuses a line of the
 *  other kind and writes nothing). Pinned by credit-lines-model.test.ts. */
export function decideBody(lineId: string, action: "approve" | "reject", note: string | null, kind: CapacityKind) {
  return { line_id: lineId, action, note, kind };
}

type SoldTotal = { amount_cents?: number; bonus_cents?: number };
export type SoldWeek = { places?: ({ place_id?: string; currency?: string } & Record<string, unknown>)[] };

/** Each place's voucher credit sold (price plus bonus) over the weeks the
 *  sales read answers, by place id. A place sells in one currency; a second
 *  one in the window is left out rather than added to the first. */
export function creditSoldByPlace(weeks: readonly SoldWeek[]): Record<string, CreditSold> {
  const out: Record<string, CreditSold> = {};
  for (const w of weeks) {
    for (const p of w.places ?? []) {
      if (!p.place_id) continue;
      const currency = String(p.currency ?? "").toUpperCase();
      const row = (out[p.place_id] ??= { cents: 0, currency });
      if (row.currency !== currency) continue;
      for (const size of ["small", "medium", "big"]) {
        const t = p[size] as SoldTotal | undefined;
        row.cents += (t?.amount_cents ?? 0) + (t?.bonus_cents ?? 0);
      }
    }
  }
  return out;
}

export const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

export function ageDays(iso: string): string {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d < 1 ? "today" : d === 1 ? "1 day" : `${d} days`;
}

/** The rate a live limit's increase was converted at; "—" until it is live
 *  (the rate is the go-live day's). */
export function source(l: AdminCreditLine): string {
  if (l.fx_source === "legacy") return "Carried over";
  if (l.fx_source === "manual") return "Granted";
  if (l.fx_source === "identity") return "USD";
  if (!l.accepted_at) return "—";
  return `${l.fx_rate} (ECB, ${l.fx_date ? formatShortDate(`${l.fx_date}T12:00:00Z`) : "?"})`;
}

/** What the request asks for: the new total, and the limit it grows from. */
export function asks(l: Pick<AdminCreditLine, "usd_cents" | "raises_from_usd_cents" | "local_cents" | "currency">): string {
  if (l.usd_cents === null) return money(l.local_cents, l.currency);
  const to = money(l.usd_cents, "USD");
  return l.raises_from_usd_cents ? `${money(l.raises_from_usd_cents, "USD")} → ${to}` : to;
}

type LogEntry = { word: string; by: string | null; at: string | null; note: string | null };

/** Approved, and waiting for the place's Stripe account to take payments. */
export const awaitingStripe = (l: Pick<AdminCreditLine, "status" | "ended_at" | "accepted_at">): boolean =>
  l.status === "approved" && !l.ended_at && l.accepted_at === null;

/**
 * What was decided about a request, in order (MESITA-5690): the decision
 * (approved, rejected, withdrawn, granted or carried over), when it went live,
 * and its end with the Commerce account. Each entry holds what is stored: one
 * decided before the decider was kept, or by an account that is gone, has no
 * name. A pending request has none.
 */
export function decisionLog(l: Pick<AdminCreditLine, "status" | "fx_source" | "decided_at" | "decision_note" | "ended_at" | "end_note" | "decided_by_email" | "ended_by_email" | "accepted_at">): LogEntry[] {
  if (l.status === "pending") return [];
  const word = l.status === "rejected" ? "Rejected"
    : l.status === "withdrawn" ? "Withdrawn"
    : l.fx_source === "manual" ? "Granted"
    : l.fx_source === "legacy" ? "Carried over"
    : "Approved";
  const log: LogEntry[] = [{ word, by: l.decided_by_email ?? null, at: l.decided_at, note: l.decision_note }];
  // It goes live with Mesita's approval or Stripe, whichever is last.
  if (l.status === "approved" && l.accepted_at && (l.fx_source === "ecb" || l.fx_source === "identity")) {
    log.push({ word: "Live", by: null, at: l.accepted_at, note: null });
  }
  if (l.ended_at) log.push({ word: "Ended", by: l.ended_by_email ?? null, at: l.ended_at, note: l.end_note });
  return log;
}

/** "Approved by pato@mesita.app, Dec 4, 2026, 3:10 PM": the name and the time only where stored. */
export function logText(e: LogEntry): string {
  return `${e.word}${e.by ? ` by ${e.by}` : ""}${e.at ? `, ${formatDateTime(e.at)}` : ""}`;
}

/**
 * Every limit the place got before, oldest first (MESITA-5690): each approved
 * one, live or ended, other than the request itself. A rejected or withdrawn
 * request never was one, and neither is a limit of the other kind. Empty =
 * this is the place's first request of its kind.
 */
export function earlierLines<T extends Pick<AdminCreditLine, "id" | "place_id" | "status" | "signed_at" | "kind">>(lines: T[], request: Pick<AdminCreditLine, "id" | "place_id" | "kind">): T[] {
  return lines
    .filter((x) => x.place_id === request.place_id && x.id !== request.id && x.status === "approved" && kindOf(x) === kindOf(request))
    .sort((a, b) => a.signed_at.localeCompare(b.signed_at) || a.id.localeCompare(b.id));
}

/** A place's credit sold, as the Special list prints it: a floor when the
 *  sales read was cut short, and "Not read" when it failed. */
export function soldText(sold: { sold: Record<string, CreditSold> | null; sold_capped: boolean }, placeId: string): string {
  if (!sold.sold) return "Not read";
  const row = sold.sold[placeId];
  if (!row) return sold.sold_capped ? "Not read" : "None";
  return `${sold.sold_capped ? "At least " : ""}${money(row.cents, row.currency)}`;
}

/** Why Approve is off, or null. Stripe never is the reason: an approved limit
 *  waits for it. */
export function approveBlock(l: AdminCreditLine): string | null {
  if (l.place_currency !== l.currency) return `The place's currency is ${l.place_currency} now`;
  // MESITA-7125: both sign before Mesita approves; the server refuses too.
  if (l.guarantors?.some((g) => g.live && g.state === "invited")) return "The guarantor has not signed yet";
  return null;
}

/** Why this decision cannot be sent yet, or null: the server refuses a reject
 *  with no note (MESITA-5550, MESITA-5591), and the place reads it. */
export function noteRefusal(action: "approve" | "reject", note: string): string | null {
  if (note.trim()) return null;
  if (action === "reject") return "Write the reason for the rejection. The place sees it.";
  return null;
}

/** A request of a Commerce account that is not open is over (MESITA-7123). */
const past = (l: Pick<AdminCreditLine, "commerce_account_status">) => (l.commerce_account_status ?? "open") !== "open";

/** The State column: one word for where a request stands. */
export function requestState(l: AdminCreditLine): { word: string; tone: "warning" | "success" | "danger" | "neutral" } {
  if (l.status === "rejected") return { word: "Rejected", tone: "danger" };
  if (l.status === "withdrawn") return { word: "Withdrawn", tone: "neutral" };
  if (l.ended_at || past(l)) return { word: "Ended", tone: "neutral" };
  if (l.status === "pending") return { word: "Waiting", tone: "warning" };
  return awaitingStripe(l) ? { word: "Waiting for Stripe", tone: "warning" } : { word: "Live", tone: "success" };
}

/** Waiting ones first, oldest first; then the rest, newest first. */
export function requestsInOrder(lines: AdminCreditLine[]): AdminCreditLine[] {
  const waiting = (l: AdminCreditLine) => requestState(l).word === "Waiting";
  return [...lines].sort((a, b) =>
    waiting(a) !== waiting(b) ? (waiting(a) ? -1 : 1) : waiting(a) ? a.signed_at.localeCompare(b.signed_at) : b.signed_at.localeCompare(a.signed_at),
  );
}
