// A visit's modal body (MESITA-5379; its own file since MESITA-5799, so a test
// can render it): who handled the bill, then the bill's breakdown, every part
// the server sent; a zero part reads "—", except Cashback earned, which has
// no line on a visit that earned none (MESITA-6065). A cancelled visit says why, and the
// waiter's note under the reason.

import { cancelNote, cancelReason, money, waiterName, type MonitorRow } from "@/lib/monitor";
import { collectedCents } from "@/lib/monitor-columns";
import { Line } from "./RowModal";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";

const n = (row: MonitorRow, k: string) => Number(row.payload[k] ?? 0);
const isSplit = (row: MonitorRow) => row.payload.split === true;

/** The waiter's note: their own free text, printed as text (React escapes
 *  it), never as markup, kept on its lines and wrapped at any width. */
function Note({ note }: { note: string }) {
  return (
    <div className="pb-1.5 text-sm">
      <dt className="sr-only">Note</dt>
      <dd className="text-muted-foreground break-words whitespace-pre-wrap">{note}</dd>
    </div>
  );
}

/** `t` is the console's (useT in the modal); a test renders it in English. */
export function VisitBreakdown({ row, t = EN_T }: { row: MonitorRow; t?: TFunction }) {
  const part = (k: string) => (n(row, k) > 0 ? money(n(row, k), row.currency) : "—");
  // MESITA-5799: the waiter code that handled the bill; no line for a visit
  // no code was entered on.
  const waiter = waiterName(row);
  const waiterLine = waiter ? <Line label="Waiter" value={waiter} /> : null;
  const cashbackLine = n(row, "cashback_cents") > 0 ? <Line label="Cashback earned" value={part("cashback_cents")} muted /> : null;
  if (isSplit(row)) {
    return (
      <dl className="flex flex-col">
        {waiterLine}
        <Line label="Shares" value={String(n(row, "shares"))} />
        <Line label="Tip" value={part("tip_cents")} />
        {cashbackLine}
        <Line label="Total" value={money(n(row, "shares_total_cents"), row.currency)} strong top />
      </dl>
    );
  }
  const billed = row.payload.bill_cents != null;
  const why = cancelReason(row, t);
  if (why) {
    const note = cancelNote(row);
    return (
      <dl className="flex flex-col">
        {waiterLine}
        <Line label="Why" value={why} />
        {note ? <Note note={note} /> : null}
        <Line label="Bill" value={billed ? money(n(row, "bill_cents"), row.currency) : "—"} />
        <Line label="Tip" value={part("tip_cents")} />
        <Line label="Collected" value="Nothing" strong top />
      </dl>
    );
  }
  return (
    <dl className="flex flex-col">
      {waiterLine}
      <Line label="Bill" value={billed ? money(n(row, "bill_cents"), row.currency) : "—"} />
      <Line label="Tip" value={part("tip_cents")} />
      {n(row, "card_cents") > 0 ? <Line label="Card" value={part("card_cents")} /> : null}
      <Line label="Cash" value={part("outside_cents")} />
      <Line label="Credit" value={part("credit_cents")} />
      {cashbackLine}
      <Line label="Total" value={billed ? money(collectedCents(row), row.currency) : "—"} strong top />
    </dl>
  );
}
