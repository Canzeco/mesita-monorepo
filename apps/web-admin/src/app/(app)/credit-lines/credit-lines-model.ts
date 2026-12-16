// Credit lines: what the page reads from a line, apart from how it draws it
// (split from CreditLinesClient.tsx, MESITA-7024). Pinned by
// credit-lines-model.test.ts.

import { formatDateTime, formatShortDate, money } from "@/lib/format";
import type { AdminCreditLine } from "./actions";

/**
 * A request's questionnaire answers as the row reads them (MESITA-5648): each
 * question's label as it was asked, stored with the answer by the server
 * (MESITA-5598), and the answer as a person reads it. Null when the line
 * carries none: a request sent before the questionnaire, a carried-over or a
 * granted line. The average bill is stored as a bare whole number of the
 * line's currency and reads with it (MX$350).
 */
export function answersOf(raw: unknown, currency: string): { key: string; label: string; answer: string }[] | null {
  if (!Array.isArray(raw)) return null;
  const out: { key: string; label: string; answer: string }[] = [];
  for (const item of raw) {
    const a = (item ?? {}) as { key?: unknown; label?: unknown; value?: unknown; display?: unknown };
    if (typeof a.key !== "string" || !["string", "number", "boolean"].includes(typeof a.value)) continue;
    const answer = a.key === "average_bill" && typeof a.value === "number"
      ? money(a.value * 100, currency)
      : typeof a.display === "string" && a.display ? a.display : typeof a.value === "boolean" ? (a.value ? "Yes" : "No") : String(a.value);
    out.push({ key: a.key, label: typeof a.label === "string" && a.label ? a.label : a.key, answer });
  }
  return out.length ? out : null;
}

export const pct = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

export function ageDays(iso: string): string {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d < 1 ? "today" : d === 1 ? "1 day" : `${d} days`;
}

export function source(l: AdminCreditLine): string {
  if (l.fx_source === "legacy") return "Carried over";
  if (l.fx_source === "manual") return "Granted";
  if (l.fx_source === "identity") return "USD";
  return `${l.fx_rate} (ECB, ${l.fx_date ? formatShortDate(l.fx_date) : "?"})`;
}

type LogEntry = { word: string; by: string | null; at: string | null; note: string | null };

/**
 * What was decided about a line, in order (MESITA-5690): the decision
 * (approved, rejected, withdrawn, granted or carried over) and, for an ended
 * line, the end. Each entry holds what the line stores: a line decided before
 * the decider was kept, or by an account that is gone, has no name. A pending
 * request has none.
 */
/** MESITA-6751: an approved line the owner has not accepted yet (an older
 *  server sends no accepted_at: read as accepted). */
export const awaitingOwner = (l: Pick<AdminCreditLine, "status" | "ended_at" | "accepted_at">): boolean =>
  l.status === "approved" && !l.ended_at && l.accepted_at === null;

export function decisionLog(l: Pick<AdminCreditLine, "status" | "fx_source" | "decided_at" | "decision_note" | "ended_at" | "end_note" | "decided_by_email" | "ended_by_email" | "accepted_at" | "accepted_by_email">): LogEntry[] {
  if (l.status === "pending") return [];
  const word = l.status === "rejected" ? "Rejected"
    : l.status === "withdrawn" ? "Withdrawn"
    : l.fx_source === "manual" ? "Granted"
    : l.fx_source === "legacy" ? "Carried over"
    : "Approved";
  const log: LogEntry[] = [{ word, by: l.decided_by_email ?? null, at: l.decided_at, note: l.decision_note }];
  // MESITA-6751: a requested line is live from the owner's acceptance.
  if (l.status === "approved" && l.accepted_at && (l.fx_source === "ecb" || l.fx_source === "identity")) {
    log.push({ word: "Accepted", by: l.accepted_by_email ?? null, at: l.accepted_at, note: null });
  }
  if (l.ended_at) log.push({ word: "Ended", by: l.ended_by_email ?? null, at: l.ended_at, note: l.end_note });
  return log;
}

/** "Approved by pato@mesita.app, Dec 4, 2026, 3:10 PM": the name and the time only where stored. */
export function logText(e: LogEntry): string {
  return `${e.word}${e.by ? ` by ${e.by}` : ""}${e.at ? `, ${formatDateTime(e.at)}` : ""}`;
}

/**
 * Every line the place holds or held, oldest first (MESITA-5690): each
 * approved line, live or ended, other than the request itself. A rejected or
 * withdrawn request was never a line. Empty = this is the place's first
 * request.
 */
export function earlierLines<T extends Pick<AdminCreditLine, "id" | "place_id" | "status" | "signed_at">>(lines: T[], request: Pick<AdminCreditLine, "id" | "place_id">): T[] {
  return lines
    .filter((x) => x.place_id === request.place_id && x.id !== request.id && x.status === "approved")
    .sort((a, b) => a.signed_at.localeCompare(b.signed_at) || a.id.localeCompare(b.id));
}

/** Why Approve is off, or null. */
export function approveBlock(l: AdminCreditLine): string | null {
  if (!l.stripe_charging) return "Stripe doesn't charge in this mode";
  if (l.place_currency !== l.currency) return `The place's currency is ${l.place_currency} now`;
  // MESITA-7125: both sign before Mesita approves; the server refuses too.
  if (l.guarantors?.some((g) => g.live && g.state === "invited")) return "The guarantor has not signed yet";
  return null;
}

/**
 * Why this decision cannot be sent yet, or null. Reject and End each need a
 * note the place reads: the server refuses a reject without one with
 * `note_required` (MESITA-5550), and this says so before the click reaches it
 * (MESITA-5591).
 */
export function noteRefusal(action: "approve" | "reject" | "end", note: string): string | null {
  if (note.trim()) return null;
  if (action === "reject") return "Write the reason for the rejection. The place sees it.";
  if (action === "end") return "Write a note saying why the line ends.";
  return null;
}
