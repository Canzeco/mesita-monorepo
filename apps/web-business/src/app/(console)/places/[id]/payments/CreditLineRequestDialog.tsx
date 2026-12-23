"use client";

// Request your balance limit (MESITA-7407, first MESITA-5409). One click: the
// first size open to the place is picked, and Send request accepts the terms
// shown. Mesita approves or rejects it; nothing is signed again.
//
// A size is the new total. The server marks each one open or closed; one the
// place already has is not drawn, one that opens later is greyed with its
// reason. The rule is the server's alone (MESITA-5686).
//
// MESITA-7561 (Pato, 2026-12-20, "better design for this modal"): a card a
// size with the place's money under it, then the facts as rows (the rate and
// Mesita's fee), and one sentence that links the terms.
//
// MESITA-5766, MESITA-5895: past the month's number of requests the server
// answers request_limit and the dialog names the day a slot frees. Tab and
// Escape stay inside the box (useModalKeys).

import { useEffect, useRef, useState } from "react";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { blockSentence, bpsPct, closedReason, liveUsd, money, REQUEST_LIMIT, REQUEST_LIMIT_SOON, retryDay, shortDay, TERMS_CHANGED, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { useLanguage, useT } from "@/i18n/useT";
import { useModalKeys } from "@/lib/use-modal-keys";
import { onRovingKey, rovingStop } from "@/lib/roving-radio";
import { QUIET } from "./rows";
import type { UseCreditLines } from "./CreditLineRow";

export function CreditLineRequestDialog({
  catalog,
  currency,
  lines,
  flow,
  special = false,
}: {
  catalog: CreditLineCatalog;
  currency: string;
  lines: readonly CreditLineView[];
  flow: UseCreditLines;
  /** MESITA-7726: the request is for Future Sales capacity: its own title, words
   *  and terms, and no Mesita fee row (a Special sale has shares instead). */
  special?: boolean;
}) {
  const t = useT();
  const { language } = useLanguage();
  const box = useRef<HTMLDivElement>(null);
  const [showTerms, setShowTerms] = useState(false);
  const firstChip = useRef<HTMLButtonElement>(null);
  const sending = flow.busy === "send";
  const from = liveUsd(lines);
  // A size the place already has is not a choice.
  const options = catalog.options.filter((o) => o.closed_code !== "held");
  const option = catalog.options.find((o) => o.usd_cents === flow.usd) ?? null;
  const closed = options.filter((o) => !o.open);
  const firstOpen = options.findIndex((o) => o.open);
  // The amount radiogroup's keys (MESITA-6029): sizes by their cents, only open ones pickable.
  const sizes = options.map((o) => o.usd_cents);
  const openSize = (cents: number) => options.some((o) => o.usd_cents === cents && o.open);
  const sizeStop = rovingStop(sizes, flow.usd, openSize);

  // Focus the first amount on open; give focus back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstChip.current?.focus();
    return () => opener?.focus();
  }, []);

  // MESITA-5849: the server refused the request because the terms changed;
  // the page refetches the text and the dialog opens it to read before a new tap.
  // Only a refusal while this dialog is open counts.
  const termsTickSeen = useRef(flow.termsRefusedTick);
  useEffect(() => {
    if (flow.termsRefusedTick === termsTickSeen.current) return;
    termsTickSeen.current = flow.termsRefusedTick;
    setShowTerms(true);
  }, [flow.termsRefusedTick]);

  const close = () => {
    if (!sending) flow.cancel();
  };
  useModalKeys(box, true, close);

  const limitDay = retryDay(flow.limitRetryAt, language);
  const limitSentence = limitDay ? t(REQUEST_LIMIT, { date: limitDay }) : t(REQUEST_LIMIT_SOON);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ds-dim p-4" role="presentation" onClick={close}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="credit-request-title"
        className="bg-background flex max-h-[90dvh] w-full max-w-md flex-col gap-4 rounded-2xl p-5 text-ds-subhead shadow-ds-float sm:p-6"
        onClick={(e) => e.stopPropagation()}
        data-credit-request-box
      >
        <h2 id="credit-request-title" className="text-ds-callout font-semibold">
          {special
            ? t(from === null ? "commerce.label.requestSpecialCapacity" : "commerce.label.requestMoreSpecialCapacity")
            : from === null ? t("commerce.label.requestYourBalanceLimit") : t("commerce.label.requestAHigherLimit")}
        </h2>
        <div className="-mx-5 -my-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-1 sm:-mx-6 sm:px-6" data-credit-request-body>
          <p className="text-muted-foreground -mt-2">{from === null ? t(special ? "credit.special.requestAbout" : "credit.requestAbout") : t(special ? "credit.special.raiseAbout" : "credit.raiseAbout", { from: money(from, "USD") })}</p>
          {/* MESITA-7561: one card a size, the dollars large and the place's
              money under them; a size that opens later is a line below. */}
          <div
            className="grid grid-cols-2 gap-2"
            role="radiogroup"
            aria-label={t("common.label.amount")}
            // MESITA-6029: one Tab stop and the arrow keys over the open sizes.
            onKeyDown={(e) => {
              if (!sending) onRovingKey(e, sizes, flow.usd, flow.pick, openSize);
            }}
          >
            {options.filter((o) => o.open).map((o) => {
              const on = flow.usd === o.usd_cents;
              const local = catalog.fx && catalog.fx.source !== "identity" ? `≈ ${money(o.local_cents, currency)}` : null;
              return (
                <button
                  key={o.usd_cents}
                  ref={options.indexOf(o) === firstOpen ? firstChip : undefined}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={o.usd_cents === sizeStop ? 0 : -1}
                  disabled={sending}
                  data-credit-size={o.usd_cents}
                  data-credit-size-open
                  className={cn(
                    "flex min-h-16 flex-col items-start justify-center rounded-xl border px-4 py-3 text-left transition disabled:opacity-60",
                    on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:bg-muted",
                    FOCUS_RING_CLASS,
                  )}
                  onClick={() => flow.pick(o.usd_cents)}
                >
                  <span className="text-ds-body font-semibold tabular-nums">{money(o.usd_cents, "USD")}</span>
                  {local ? <span className={cn("text-ds-caption-1 tabular-nums", on ? "text-background/75" : "text-muted-foreground")}>{local}</span> : null}
                </button>
              );
            })}
          </div>
          {closed.length > 0 ? (
            <ul className="text-muted-foreground -mt-2 flex flex-col gap-0.5 text-ds-caption-1" data-credit-sizes-closed>
              {closed.map((o) => {
                const why = closedReason(o, special);
                return (
                  <li key={o.usd_cents} id={`credit-size-${o.usd_cents}`} data-credit-size={o.usd_cents} data-credit-size-open={false}>
                    {t(why.key, why.values)}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {catalog.fx ? (
            option?.open ? (
              // The facts, one row each: the rate the cards were worked at, and Mesita's fee.
              // Future Sales capacity in US dollars has neither fact, so no box.
              special && catalog.fx.source === "identity" ? null : <dl className="border-border divide-border divide-y rounded-xl border" data-credit-preview>
                {catalog.fx.source === "identity" ? null : (
                  <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                    <dt className="text-muted-foreground shrink-0">{t("credit.rateLabel")}</dt>
                    <dd className="text-right">
                      <span className="tabular-nums">{t("credit.rateValue", { rate: Number(catalog.fx.rate).toFixed(4), currency, date: shortDay(catalog.fx.rate_date, language) })}</span>
                      <span className="text-muted-foreground block text-ds-caption-1">{t("credit.rateFixed")}</span>
                    </dd>
                  </div>
                )}
                {special ? null : (
                  <div className="flex items-baseline justify-between gap-4 px-4 py-3">
                    <dt className="text-muted-foreground shrink-0">{t("credit.feeLabel")}</dt>
                    <dd className="text-right">{t("credit.feeValue", { today: bpsPct(catalog.fee.fee_bps) })}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="text-muted-foreground">{t("credit.pickAmount")}</p>
            )
          ) : (
            <p className={cn(ERROR_BOX_CLASS, "text-ds-subhead")}>{catalog.fx_error?.error ?? t("credit.fxError")}</p>
          )}
          <p className="text-muted-foreground break-words">
            {t("credit.sendAccepts", { name: catalog.signer.name ?? catalog.signer.email ?? t("commerce.label.theOwner") })}{" "}
            <button type="button" className={cn("text-foreground underline underline-offset-2", FOCUS_RING_CLASS)} aria-expanded={showTerms} onClick={() => setShowTerms((v) => !v)}>
              {t(special ? "credit.special.terms" : "credit.balanceLimitTerms")}
            </button>
            .
          </p>
          {showTerms ? (
            <div className="bg-muted/40 border-border rounded-lg border p-3 text-ds-caption-1 break-words whitespace-pre-line" data-credit-terms>
              {catalog.terms.text}
            </div>
          ) : null}
        </div>
        {/* The send button is off whenever the server would refuse: say why. */}
        {!catalog.can_request ? (
          <p className="bg-status-amber text-status-amber-foreground rounded-lg px-3 py-2" data-credit-blocked={catalog.blocked_by ?? "unknown"}>
            {blockSentence(catalog.blocked_by, t) ?? t("credit.block.closed")}
          </p>
        ) : null}
        {flow.dialogError ? (
          <p role="alert" className={cn(ERROR_BOX_CLASS, "text-ds-subhead break-words")} data-credit-request-limit={flow.dialogError === REQUEST_LIMIT || undefined}>
            {flow.dialogError === REQUEST_LIMIT ? limitSentence : flow.dialogError === TERMS_CHANGED ? t(TERMS_CHANGED) : flow.dialogError}
          </p>
        ) : null}
        {/* The foot: a rule above, and two buttons that share the width on a phone. */}
        <div className="border-border -mx-5 flex gap-2 border-t px-5 pt-4 sm:-mx-6 sm:justify-end sm:px-6">
          <button type="button" className={cn(PILL_BUTTON_CLASS, "h-10 flex-1 justify-center px-4 text-ds-subhead sm:flex-none", QUIET)} disabled={sending} onClick={close}>
            {t("common.label.cancel")}
          </button>
          <button
            type="button"
            className={cn(PILL_BUTTON_CLASS, "h-10 flex-1 justify-center px-4 text-ds-subhead sm:flex-none")}
            disabled={!option?.open || !catalog.fx || sending || !catalog.can_request}
            onClick={() => void flow.send()}
          >
            {sending ? t("common.label.sending") : t("commerce.label.sendRequest")}
          </button>
        </div>
      </div>
    </div>
  );
}
