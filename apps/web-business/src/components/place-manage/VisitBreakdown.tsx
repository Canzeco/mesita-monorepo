// A visit's modal body (MESITA-5379; its own file so a test
// can render it): the bill's breakdown, every part
// the server sent; a zero part reads "—", except Cashback earned, which has
// no line on a visit that earned none (MESITA-6065). A cancelled visit says why, and the
// waiter's note under the reason.

import { cancelNote, cancelReason, cardPart, cardPartText, collectedCents, isSplit, isStampOnly, money, payloadNumber, type MonitorRow } from "@/lib/monitor";
import { Line } from "./RowModal";
import type { TFunction } from "i18next";
import { EN_T } from "@/i18n/english";
import { word } from "@/i18n/word";


/** The waiter's note: their own free text, printed as text (React escapes
 *  it), never as markup, kept on its lines and wrapped at any width. */
function Note({ note }: { note: string }) {
  return (
    <div className="pb-2 text-ds-subhead">
      <dt className="sr-only">{word("monitor.label.note")}</dt>
      <dd className="text-muted-foreground break-words whitespace-pre-wrap">{note}</dd>
    </div>
  );
}

/** Stripe's reference of each card payment of a visit (MESITA-8051); [] from an older function. */
export function paymentRefs(row: MonitorRow): string[] {
  const refs = row.payload.payment_refs;
  return Array.isArray(refs) ? refs.filter((r): r is string => typeof r === "string" && r.length > 0) : [];
}

/** `t` is the console's (useT in the modal); a test renders it in English. */
export function VisitBreakdown({ row, t = EN_T }: { row: MonitorRow; t?: TFunction }) {
  const part = (k: string) => (payloadNumber(row, k) > 0 ? money(payloadNumber(row, k), row.currency) : "—");
  const cashbackLine = payloadNumber(row, "cashback_cents") > 0 ? <Line label={t("monitor.label.cashbackEarned")} value={part("cashback_cents")} muted /> : null;
  // MESITA-8065: what the visit did on the guest's card, when it did anything.
  const cardLine = cardPart(row) ? <Line label={t("monitor.label.stamps")} value={cardPartText(row)} muted /> : null;
  if (isStampOnly(row)) return <dl className="flex flex-col">{cardLine}</dl>;
  if (isSplit(row)) {
    return (
      <dl className="flex flex-col">
        <Line label={t("monitor.label.shares")} value={String(payloadNumber(row, "shares"))} />
        <Line label={t("monitor.label.tip")} value={part("tip_cents")} />
        {cashbackLine}
        <Line label={t("monitor.label.total")} value={money(payloadNumber(row, "shares_total_cents"), row.currency)} strong top />
      </dl>
    );
  }
  const billed = row.payload.bill_cents != null;
  const why = cancelReason(row, t);
  if (why) {
    const note = cancelNote(row);
    return (
      <dl className="flex flex-col">
        <Line label={t("monitor.label.why")} value={why} />
        {note ? <Note note={note} /> : null}
        <Line label={t("monitor.label.bill")} value={billed ? money(payloadNumber(row, "bill_cents"), row.currency) : "—"} />
        <Line label={t("monitor.label.tip")} value={part("tip_cents")} />
        <Line label={t("monitor.label.collected")} value="Nothing" strong top />
      </dl>
    );
  }
  return (
    <dl className="flex flex-col">
      <Line label={t("monitor.label.bill")} value={billed ? money(payloadNumber(row, "bill_cents"), row.currency) : "—"} />
      <Line label={t("monitor.label.tip")} value={part("tip_cents")} />
      <Line label={t("monitor.label.outsideMesita")} value={part("outside_cents")} />
      <Line label={t("monitor.label.cardInMesita")} value={part("card_cents")} />
      {/* MESITA-8051: Stripe's id of each card payment, the one the guest's ticket shows. */}
      {paymentRefs(row).map((ref) => (
        <Line key={ref} label={t("monitor.label.stripeReference")} value={ref} muted />
      ))}
      <Line label={t("monitor.label.creditInMesita")} value={part("credit_cents")} />
      {cashbackLine}
      {cardLine}
      <Line label={t("monitor.label.total")} value={billed ? money(collectedCents(row), row.currency) : "—"} strong top />
    </dl>
  );
}
