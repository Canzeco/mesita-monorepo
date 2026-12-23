"use client";

// Commerce › Account › the requests (MESITA-5432, MESITA-7407): what is live,
// then the history, newest first. Each row reads the total asked for, its
// status and when; it opens its rate, terms and fee range. A request still
// waiting shows only on the Balance limit row, and what guests hold only on the
// bar (./CreditBar).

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
import { word } from "@/i18n/word";

function lineLabel(l: CreditLineView, t: TFunction): string {
  const local = money(l.local_cents, l.currency);
  if (l.kind === "legacy") return t("credit.table.legacy", { amount: local });
  if (l.kind === "manual" || l.usd_cents === null) return t("credit.table.manual", { amount: local });
  const from = l.raises_from_usd_cents ?? 0;
  const to = money(l.usd_cents, "USD");
  return from > 0 ? t("credit.table.raise", { from: money(from, "USD"), to }) : to;
}

function statusOf(l: CreditLineView, t: TFunction, lng: string): string {
  if (l.state === "ended") return t("credit.table.endedOn", { date: day(l.ended_at, undefined, lng) });
  if (l.state === "rejected") return t("credit.table.notApprovedOn", { date: day(l.decided_at, undefined, lng) });
  if (l.state === "withdrawn") return t("credit.table.withdrawnOn", { date: day(l.decided_at, undefined, lng) });
  return t("credit.table.liveOn", { date: day(l.accepted_at ?? l.decided_at, undefined, lng) });
}

const BOX: Record<"live" | "rejected" | "ended" | "withdrawn", { label: string; color: StatusColor }> = {
  live: { get label() { return word("commerce.label.live"); }, color: "green" },
  rejected: { get label() { return word("commerce.label.notApproved"); }, color: "red" },
  ended: { get label() { return word("commerce.label.ended"); }, color: "grey" },
  withdrawn: { get label() { return word("commerce.label.withdrawn"); }, color: "grey" },
};

export function CreditLinesTable({
  lines,
  special = false,
}: {
  lines: CreditLineView[];
  /** MESITA-7726: Future Sales capacity's requests: their own title, and no fee
   *  range (a Special sale has shares, not a Mesita fee). */
  special?: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [open, setOpen] = useState<string | null>(null);
  const newest = [...lines].sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at));
  const shown = [...newest.filter((l) => l.state === "live"), ...newest.filter((l) => l.state === "rejected" || l.state === "withdrawn" || l.state === "ended")];
  if (shown.length === 0) return null;

  return (
    <section className="border-hairline border-t px-4 pt-4 pb-2 text-ds-subhead sm:px-6" aria-labelledby={special ? "special-lines-title" : "credit-lines-title"}>
      <h3 id={special ? "special-lines-title" : "credit-lines-title"} className="font-sans font-medium">
        {t(special ? "credit.special.table.title" : "credit.table.title")}
      </h3>
      <ul className="divide-hairline border-hairline mt-2 divide-y border-t">
        {shown.map((l) => {
          const expanded = open === l.id;
          const note = l.state === "ended" ? l.end_note : l.decision_note;
          const box = BOX[l.state as keyof typeof BOX];
          return (
            <li key={l.id} data-credit-line={l.state}>
              <button
                type="button"
                className={cn("flex min-h-11 w-full items-start gap-3 py-3 text-left", FOCUS_RING_CLASS)}
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : l.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={cn("tabular-nums break-words", l.state === "live" ? "font-medium" : "text-muted-foreground")}>{lineLabel(l, t)}</span>
                    <StatusBox label={box.label} color={box.color} />
                  </span>
                  <span className="text-muted-foreground mt-1 block text-ds-caption-1 break-words">
                    {t("credit.table.requestedStatus", { date: day(l.signed_at, undefined, language), status: statusOf(l, t, language) })}
                  </span>
                </span>
                <CaretDownIcon size={16} className={cn("text-muted-foreground mt-0.5 shrink-0 transition-transform", expanded && "rotate-180")} aria-hidden />
              </button>
              {expanded ? (
                <dl className="text-muted-foreground mb-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-ds-caption-1">
                  {l.kind === "signed" && l.state === "live" ? (
                    <>
                      <dt>{t("commerce.label.adds")}</dt>
                      <dd className="break-words tabular-nums">{money(l.local_cents, l.currency)}</dd>
                      <dt>{t("commerce.label.rate")}</dt>
                      <dd className="break-words">{l.fx_source === "identity" ? t("credit.table.noConversion") : t("credit.table.rateLive", { rate: l.fx_rate, currency: l.currency, date: shortDay(l.fx_date, language) })}</dd>
                    </>
                  ) : null}
                  <dt>{t("commerce.label.terms")}</dt>
                  <dd className="break-words">{l.terms_version}</dd>
                  {special ? null : (
                    <>
                      <dt>{t("commerce.label.feeRange")}</dt>
                      <dd>{t("credit.table.range", { min: bpsPct(l.fee_min_bps), max: bpsPct(l.fee_max_bps) })}</dd>
                    </>
                  )}
                  {l.signed_by_email ? (
                    <>
                      <dt>{t("commerce.label.requestedBy")}</dt>
                      <dd className="break-all">{l.signed_by_email}</dd>
                    </>
                  ) : null}
                  {note ? (
                    <>
                      <dt>{t("commerce.label.note")}</dt>
                      <dd className="break-words">{note}</dd>
                    </>
                  ) : null}
                </dl>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
