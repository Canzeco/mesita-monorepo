"use client";

// Credit › the lines (MESITA-5432; always open, MESITA-5465, Pato: "you have
// a lot of space more"): the live
// lines (oldest first) and their history. A line opens its rate, terms and
// disclosed fee range. A pending request shows only on the Credit line row.
//
// MESITA-5802 (design pass): one stacked row per line at every width, so
// nothing scrolls sideways at 375 px. A row reads its number, the line in
// US$ and the place's currency, a status box (Live green, Not approved red,
// Withdrawn and Ended grey), then when it was signed and what is used; a
// live line's room left stands on the right.

import { useState } from "react";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { useLanguage, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { bpsPct, money, shortDay, type CreditLineView } from "@/lib/credit-lines";

function lineLabel(l: CreditLineView, t: TFunction): string {
  if (l.kind === "legacy") return t("credit.table.legacy", { amount: money(l.local_cents, l.currency) });
  if (l.kind === "manual") return t("credit.table.manual", { amount: money(l.local_cents, l.currency) });
  return `${l.usd_cents !== null ? `${money(l.usd_cents, "USD")} = ` : ""}${money(l.local_cents, l.currency)}`;
}

function statusOf(l: CreditLineView, t: TFunction, lng: string): string {
  if (l.state === "ended") return t("credit.table.endedOn", { date: day(l.ended_at, undefined, lng) });
  if (l.state === "rejected") return t("credit.table.notApprovedOn", { date: day(l.decided_at, undefined, lng) });
  return t("credit.table.withdrawnOn", { date: day(l.decided_at, undefined, lng) });
}

function stateBox(l: CreditLineView): { label: string; color: StatusColor } {
  if (l.state === "live") return { label: "Live", color: "green" };
  if (l.state === "rejected") return { label: "Not approved", color: "red" };
  if (l.state === "ended") return { label: "Ended", color: "grey" };
  return { label: "Withdrawn", color: "grey" };
}

export function CreditLinesTable({ lines }: { lines: CreditLineView[] }) {
  const t = useT();
  const { language } = useLanguage();
  const [open, setOpen] = useState<string | null>(null);
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const history = lines.filter((l) => l.state === "rejected" || l.state === "withdrawn" || l.state === "ended").reverse();
  if (live.length === 0 && history.length === 0) return null;
  const summary = live.length === 0
    ? "History"
    : `${t("credit.table.lines", { count: live.length })}${history.length ? " · History" : ""}`;

  const row = (l: CreditLineView, inHistory: boolean) => {
    const expanded = open === l.id;
    const note = l.state === "ended" ? l.end_note : l.decision_note;
    const box = stateBox(l);
    const detail = inHistory
      ? t("credit.table.signedStatus", { date: day(l.signed_at, undefined, language), status: statusOf(l, t, language) })
      : live.length === 1
        ? t("credit.signed.on", { date: day(l.signed_at, undefined, language) })
        : t("credit.table.signedUsed", { date: day(l.signed_at, undefined, language), amount: money(l.used_cents, l.currency) });
    return (
      <li key={l.id} data-credit-line={l.state}>
        <button
          type="button"
          className={cn("flex min-h-11 w-full items-start gap-3 py-3 text-left", FOCUS_RING_CLASS)}
          aria-expanded={expanded}
          onClick={() => setOpen(expanded ? null : l.id)}
        >
          <span className="text-muted-foreground w-5 shrink-0 tabular-nums">{l.seq ?? "—"}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={cn("tabular-nums break-words", inHistory ? "text-muted-foreground" : "font-medium")}>{lineLabel(l, t)}</span>
              <StatusBox label={box.label} color={box.color} />
            </span>
            <span className="text-muted-foreground mt-1 block text-xs break-words">{detail}</span>
          </span>
          {/* One line: its room is the credit bar's number (MESITA-7239). */}
          {inHistory || live.length === 1 ? null : (
            <span className="shrink-0 text-right">
              <span className="block font-semibold whitespace-nowrap tabular-nums">{money(l.remaining_cents, l.currency)}</span>
              <span className="text-muted-foreground block text-xs">{t("credit.table.left")}</span>
            </span>
          )}
          <CaretDownIcon size={16} className={cn("text-muted-foreground mt-0.5 shrink-0 transition-transform", expanded && "rotate-180")} aria-hidden />
        </button>
        {expanded ? (
          <dl className="text-muted-foreground mb-3 ml-8 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {l.kind === "signed" ? (
              <>
                <dt>Rate</dt>
                <dd className="break-words">{l.fx_source === "identity" ? t("credit.table.noConversion") : t("credit.table.rateSent", { rate: l.fx_rate, currency: l.currency, date: shortDay(l.fx_date, language) })}</dd>
              </>
            ) : null}
            <dt>Terms</dt>
            <dd className="break-words">{l.terms_version}</dd>
            <dt>Disclosed range</dt>
            <dd>{t("credit.table.range", { min: bpsPct(l.fee_min_bps), max: bpsPct(l.fee_max_bps) })}</dd>
            {l.signed_by_email ? (
              <>
                <dt>Signed by</dt>
                <dd className="break-all">{l.signed_by_email}</dd>
              </>
            ) : null}
            {note ? (
              <>
                <dt>Note</dt>
                <dd className="break-words">{note}</dd>
              </>
            ) : null}
          </dl>
        ) : null}
      </li>
    );
  };

  return (
    <section className="border-hairline border-t px-4 pt-4 pb-2 text-sm sm:px-6" aria-labelledby="credit-lines-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h3 id="credit-lines-title" className="font-sans font-medium">
          {summary}
        </h3>
        {live.length > 1 ? <p className="text-muted-foreground text-xs">{t("credit.linesOldestFirst")}</p> : null}
      </div>
      <ul className="divide-hairline border-hairline mt-2 divide-y border-t">
        {live.map((l) => row(l, false))}
        {history.map((l) => row(l, true))}
      </ul>
    </section>
  );
}
