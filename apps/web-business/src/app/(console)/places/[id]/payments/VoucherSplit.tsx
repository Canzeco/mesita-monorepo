"use client";

// THE "?" BESIDE EACH VOUCHER SWITCH (MESITA-5695, Pato 2026-12-04, Genesis
// D2: "next to each voucher switch, a question-mark control opens the detail
// of how a sale of that voucher is divided … clear and graphic"). One panel a
// voucher, switched on or off: five lines and one bar.
//
//   Guest pays          the catalog's price
//   You receive (N%)    place_cents   } the server's split (fee.ts saleSplit,
//   Mesita fee (M%)     fee_cents     } the buy's own fee): they add up to the price
//   Credits you issue   credit_cents  (price now, bonus after the bonus wait)
//   Credit line used    credit_cents  (the line counts face value, bonus included)
//
// Every amount is the server's (business-payments-get); this file divides
// nothing but the bar's widths, and the percentages are the place's own fee
// (fee_bps), never a constant. The owner sees the place's share and Mesita's
// fee only: Stripe's processing fee and Mesita's net are Admin's
// (MESITA-5603). The bar is labelled in words and amounts, not colour alone.
// Escape, the backdrop or Close shuts it and focus goes back to its "?".

import { useEffect, useRef, useState } from "react";
import { QuestionIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { VoucherLine } from "@/lib/business-api";
import { PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { QUIET } from "./rows";

const pct = (bps: number) => `${bps / 100}%`;

/** "after 3 hours" from the bonus wait in seconds; "later" when unknown. */
function after(sec: number | null): string {
  if (sec === null || sec <= 0) return sec === 0 ? "right away" : "later";
  const hours = sec / 3600;
  if (Number.isInteger(hours)) return `after ${hours} hour${hours === 1 ? "" : "s"}`;
  const minutes = Math.round(sec / 60);
  return `after ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export function VoucherSplit({ name, line, feeBps, currency }: { name: string; line: VoucherLine; feeBps: number | null; currency: string }) {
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
    ? { place: line.place_cents, fee: line.fee_cents }
    : null;
  // The bar's widths, the one division here. A fee too small to see keeps a sliver.
  const feeWidth = split ? Math.max((split.fee / line.price_cents) * 100, split.fee > 0 ? 2 : 0) : 0;

  const rows: Array<{ label: string; value: string; note?: string; strong?: boolean }> = [
    { label: "Guest pays", value: money(line.price_cents), strong: true },
    ...(split && feeBps !== null
      ? [
          { label: `You receive (${pct(10000 - feeBps)})`, value: money(split.place) },
          { label: `Mesita fee (${pct(feeBps)})`, value: money(split.fee) },
        ]
      : []),
    {
      label: "Credits you issue",
      value: money(line.credit_cents),
      note: line.bonus_cents > 0 ? `${money(line.price_cents)} now, ${money(line.bonus_cents)} ${after(line.bonus_after_sec)}` : `${money(line.price_cents)} now`,
    },
    { label: "Credit line used", value: money(line.credit_cents) },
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
        className="text-muted-foreground hover:bg-muted hover:text-foreground grid size-8 shrink-0 place-items-center rounded-full transition"
        data-voucher-split
      >
        <QuestionIcon size={18} weight="bold" aria-hidden />
      </button>
      {open ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="bg-background w-full max-w-sm rounded-2xl p-5 text-sm shadow-xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-semibold">
              {name}: one sale
            </h2>
            <p className="text-muted-foreground mt-1">How {money(line.price_cents)} from a guest is divided.</p>

            {split && feeBps !== null ? (
              <figure className="mt-4" data-split-bar>
                <div className="flex h-4 w-full overflow-hidden rounded-full" aria-hidden>
                  <span className="bg-foreground h-full" style={{ width: `${100 - feeWidth}%` }} />
                  {feeWidth > 0 ? <span className="h-full bg-amber-400" style={{ width: `${feeWidth}%` }} /> : null}
                </div>
                <figcaption className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="bg-foreground inline-block size-2.5 rounded-sm" aria-hidden />
                    You {money(split.place)} · {pct(10000 - feeBps)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block size-2.5 rounded-sm bg-amber-400" aria-hidden />
                    Mesita {money(split.fee)} · {pct(feeBps)}
                  </span>
                </figcaption>
              </figure>
            ) : (
              <p className="mt-4 text-amber-800 dark:text-amber-300" data-split-unknown>
                Mesita&apos;s fee couldn&apos;t be read. Refresh the page to see the split.
              </p>
            )}

            <dl className="divide-border border-border mt-4 divide-y border-y">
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
