"use client";

import type { ReactNode } from "react";
import { CircleCheck } from "lucide-react";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { cn } from "../../lib/cn";
import { dateLocale, timeOfDay } from "../../lib/money";
import { bonusLandsWords, bonusWaitWords } from "../../lib/offers";
import type { Receipt } from "./voucher-basket";
import { CARD, OFFERS_TITLE_CLASS, readyClock } from "./voucher-money";

/** A row of the receipt: a label at the left, the value at the right. */
function ReceiptRow({ label, value, green }: { label: string; value: ReactNode; green?: boolean }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 px-4 text-ds-callout">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-semibold tabular-nums", green ? "text-ds-positive" : "text-foreground")}>{value}</span>
    </div>
  );
}

/** THE BASKET'S RECEIPT (MESITA-4647): each line, what was paid, the card,
 *  the credit now, the bonus and when, then Done. */
export function BasketReceipt({ receipt, timeZone, onDone }: { receipt: Receipt; timeZone: string | null; onDone: () => void }) {
  const t = usePlaceProfileT();
  const locale = usePlaceProfileLocale();
  const bonusAt = receipt.readyAt ? readyClock(receipt.readyAt, undefined, locale, timeZone) : "";
  const at = new Date(receipt.at);
  const when = Number.isNaN(at.getTime())
    ? ""
    : `${at.toLocaleDateString(dateLocale(locale), { month: "short", day: "numeric", ...(timeZone ? { timeZone } : {}) })} · ${timeOfDay(at, timeZone)}`;
  const paid = receipt.outcome === "paid";
  return (
    <div className="-mx-4 -mt-4 flex flex-1 shrink-0 flex-col gap-3 px-4 pt-4 pb-4" data-offer-receipt={receipt.outcome}>
      <section className={cn(CARD, "shrink-0 overflow-hidden")}>
        <div className="flex flex-col items-center gap-2 px-4 pt-5 pb-4 text-center">
          <CircleCheck className={cn("h-10 w-10", paid ? "text-ds-positive" : "text-muted-foreground")} strokeWidth={2.25} aria-hidden />
          <h3 className={OFFERS_TITLE_CLASS}>{paid ? t("wordPaid") : t("receiptConfirmingTitle")}</h3>
          <p className="text-muted-foreground text-ds-subhead">
            {paid
              ? `${t("receiptReady", { amount: receipt.pay })}${receipt.bonusCents > 0 ? ` ${bonusLandsWords(receipt.bonusCents, receipt.currency, receipt.readyAt, { locale, timeZone })}.` : ""}`
              : t("receiptConfirmingLine")}
          </p>
        </div>
        <div className="border-border divide-border divide-y border-t">
          {receipt.lines.map((l) => (
            <ReceiptRow key={l.key} label={`${l.qty} × ${l.short}`} value={l.pay} />
          ))}
          <ReceiptRow label={t("receiptYouPaid")} value={receipt.pay} />
          {receipt.card ? <ReceiptRow label={t("receiptCard")} value={`${receipt.card.label} •••• ${receipt.card.last4}`} /> : null}
          {when ? <ReceiptRow label={t("receiptDate")} value={when} /> : null}
          {/* Still confirming (tickets audit #2, MESITA-5313): nothing is
              ready yet, so no Ready now, bonus or You get until it is paid. */}
          {paid ? <ReceiptRow label={t("receiptReadyNow")} value={receipt.pay} /> : null}
          {paid && receipt.bonus ? <ReceiptRow label={bonusAt ? t("receiptBonusAt", { time: bonusAt }) : t("receiptBonusLater", { wait: bonusWaitWords(receipt.waitSec, locale) })} value={`+${receipt.bonus}`} green /> : null}
          {paid ? <ReceiptRow label={t("receiptYouGet")} value={receipt.get} green /> : null}
        </div>
      </section>
      <button type="button" onClick={onDone} className="bg-foreground text-paper mt-auto flex h-12 w-full shrink-0 items-center justify-center rounded-ds-full text-ds-callout font-semibold" data-offer-done>
        {t("wordDone")}
      </button>
    </div>
  );
}
