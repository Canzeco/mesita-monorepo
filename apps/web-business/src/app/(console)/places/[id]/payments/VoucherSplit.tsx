"use client";

// THE "?" BESIDE EACH VOUCHER SWITCH (MESITA-5695, Pato 2026-12-04, Genesis
// D2: "next to each voucher switch, a question-mark control opens the detail
// of how a sale of that voucher is divided … clear and graphic"). One panel a
// voucher, switched on or off: two bars, then five lines.
//
//   Guest pays          the catalog's price
//   You receive (N%)    place_cents   } the server's split (fee.ts saleSplit,
//   Mesita fee (M%)     fee_cents     } the buy's own fee): they add up to the price
//   Credits you issue   credit_cents  (price now, bonus after the bonus wait)
//   Credit line used    credit_cents  (the line counts face value, bonus included)
//
// THE BARS (MESITA-5795, Genesis N3 "clear split panel"): the Monitor voucher
// ticket's own SplitBarView (MESITA-5606), so the panel an owner reads before
// a sale and the ticket after it wear the same tones: the place's part the
// status green's deep words, Mesita's the brand pink, the bonus the Buy
// Credits green; each part named with its amount under the bar.
//
// Every amount is the server's (business-payments-get); this file divides
// nothing (the bar grows each part by its cents), and the percentages are the
// place's own fee (fee_bps), never a constant. The owner sees the place's
// share and Mesita's fee only: Stripe's processing fee and Mesita's net are
// Admin's (MESITA-5603). Escape, the backdrop or Close shuts it and focus goes
// back to its "?". The sentences read from the console's catalogs (`offers.*`).

import { useEffect, useRef, useState } from "react";
import { QuestionIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { TFunction } from "i18next";
import type { VoucherLine } from "@/lib/business-api";
import type { SplitBar } from "@/lib/monitor";
import { SplitBarView } from "@/components/place-manage/RowModal";
import { useT } from "@/i18n/useT";
import { FOCUS_RING_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { QUIET, WAITING } from "./rows";

const pct = (bps: number) => `${bps / 100}%`;

/** "after 3 hours" from the bonus wait in seconds; "later" when unknown. */
function after(sec: number | null, t: TFunction): string {
  if (sec === null || sec <= 0) return sec === 0 ? t("offers.rightAway") : t("offers.later");
  const hours = sec / 3600;
  if (Number.isInteger(hours)) return t("offers.afterHours", { count: hours });
  return t("offers.afterMinutes", { count: Math.round(sec / 60) });
}

export function VoucherSplit({ name, line, feeBps, currency }: { name: string; line: VoucherLine; feeBps: number | null; currency: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const titleId = `voucher-split-${name.toLowerCase()}`;
  const money = (cents: number) => moneyLabel(cents, currency);

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const split = feeBps !== null && line.place_cents !== null && line.fee_cents !== null && line.price_cents > 0
    ? { place: line.place_cents, fee: line.fee_cents, bps: feeBps }
    : null;

  const nowNote = line.bonus_cents > 0
    ? t("offers.splitNowLater", { now: money(line.price_cents), bonus: money(line.bonus_cents), when: after(line.bonus_after_sec, t) })
    : t("offers.splitNowOnly", { now: money(line.price_cents) });

  const paid: SplitBar | null = split
    ? {
        title: t("offers.splitPaid"),
        total: money(line.price_cents),
        parts: [
          { key: "place", label: `${t("offers.splitYou")} · ${pct(10000 - split.bps)}`, cents: split.place, amount: money(split.place) },
          { key: "mesita", label: `${t("offers.splitMesita")} · ${pct(split.bps)}`, cents: split.fee, amount: money(split.fee) },
        ],
      }
    : null;
  const issued: SplitBar | null = line.credit_cents > 0
    ? {
        title: t("offers.splitIssued"),
        total: money(line.credit_cents),
        parts: [
          { key: "now", label: t("offers.splitNow"), cents: line.price_cents, amount: money(line.price_cents) },
          ...(line.bonus_cents > 0
            ? [{ key: "bonus" as const, label: t("offers.splitBonus"), cents: line.bonus_cents, amount: money(line.bonus_cents), note: after(line.bonus_after_sec, t) }]
            : []),
        ],
      }
    : null;

  const rows: Array<{ label: string; value: string; note?: string; strong?: boolean }> = [
    { label: t("offers.guestPays"), value: money(line.price_cents), strong: true },
    ...(split
      ? [
          { label: t("offers.splitReceive", { pct: pct(10000 - split.bps) }), value: money(split.place) },
          { label: t("offers.splitFee", { pct: pct(split.bps) }), value: money(split.fee) },
        ]
      : []),
    { label: t("offers.splitIssued"), value: money(line.credit_cents), note: nowNote },
    { label: t("offers.splitLineUsed"), value: money(line.credit_cents) },
  ];

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${name}: how one sale is divided`}
        className={cn("text-muted-foreground hover:bg-muted hover:text-foreground grid size-10 shrink-0 place-items-center rounded-full transition", FOCUS_RING_CLASS)}
        data-voucher-split
      >
        <QuestionIcon size={20} weight="bold" aria-hidden />
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="bg-background max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl p-5 text-sm shadow-xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-semibold">
              {t("offers.splitTitle", { name })}
            </h2>
            <p className="text-muted-foreground mt-1">{t("offers.splitAbout", { amount: money(line.price_cents) })}</p>

            <div className="mt-3 space-y-1" data-split-bar>
              {paid ? (
                <SplitBarView bar={paid} />
              ) : (
                <p className={cn(WAITING, "py-2")} data-split-unknown>
                  {t("offers.splitUnknown")}
                </p>
              )}
              {issued ? <SplitBarView bar={issued} /> : null}
            </div>

            <dl className="divide-border border-border mt-3 divide-y border-y">
              {rows.map((r) => (
                <div key={r.label} className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className={cn(r.strong ? "font-medium" : "text-muted-foreground")}>
                    {r.label}
                    {r.note ? <span className="text-muted-foreground block text-xs">{r.note}</span> : null}
                  </dt>
                  <dd className={cn("shrink-0 text-right tabular-nums", r.strong ? "font-semibold" : "font-medium")}>{r.value}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-5 flex justify-end">
              <button type="button" className={cn(PILL_BUTTON_CLASS, QUIET)} autoFocus onClick={close}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
