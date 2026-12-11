"use client";

// Request a credit line (MESITA-5409; a dialog since MESITA-5432, in the same
// shell as the Credit Account dialog). Sending signs the request at the
// rate shown, frozen when sent; Mesita approves or rejects it.
//
// MESITA-5646: the request carries the questionnaire. The dialog draws the
// questions the server sent (`catalog.questionnaire`, never a list of its
// own), pre-filled with the place's last answers, and sends them with the
// request; a refused answer is marked on its question and nothing typed is
// lost. The box is a fixed head and foot around one scrolling body, so the
// amount, the error and the send button stay in reach on a phone.
//
// MESITA-5686: sizes open in order, US$1,000 first. The server marks each
// size open or closed (`sizeOpen`); a closed one is greyed, cannot be picked,
// and its reason reads under the chips. The rule is the server's alone.
//
// MESITA-5766: a place sends at most the month's number of requests (Pato's,
// in Admin). Past it the server answers request_limit and the dialog says so
// in the owner's language.
//
// MESITA-5895: the sentence names the day a slot frees (the server's
// retry_at), from one catalog key in the three languages; Tab and Escape stay
// inside the box (useModalKeys).
//
// MESITA-5802 (design pass): at 375 px the box keeps 20 px of padding, the
// fields take 16 px text (no zoom on focus), a block or a refusal is a tinted
// box (amber for a step to take, red for an error), and Cancel and Sign and
// send share the foot's width. Its sentences read from the console catalogs.
//
// MESITA-6736: on Payments setup this one dialog opens the Credits account.
// With `account` (the Credit Account is not signed yet) it also shows the
// Credit Account to read, and "Sign and send" signs it first, then sends the
// request: one signature for the owner, the server's order kept
// (needs_contract). A refusal of either reads in the box.

import { useEffect, useRef, useState } from "react";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS, PILL_BUTTON_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { blockSentence, bpsPct, closedReason, money, REQUEST_LIMIT, REQUEST_LIMIT_SOON, retryDay, shortDay, sizeOpen, TERMS_CHANGED, type CreditLineCatalog } from "@/lib/credit-lines";
import { digitsOnly, isMoneyQuestion, type Question } from "@/lib/credit-questionnaire";
import { useLanguage, useT } from "@/i18n/useT";
import { useModalKeys } from "@/lib/use-modal-keys";
import { onRovingKey, rovingStop } from "@/lib/roving-radio";
import { QUIET } from "./rows";
import type { UseCreditLines } from "./CreditLineRow";

// 16 px text on a phone, so iOS does not zoom into a field (MESITA-5802).
const FIELD = "border-border bg-card focus:border-foreground h-11 w-full rounded-lg border px-3 text-base outline-none disabled:opacity-50 sm:h-10 sm:text-sm";
const BAD = "border-destructive focus:border-destructive";
const fieldId = (key: string) => `credit-q-${key}`;

/** "MX$" · "US$": what the one money format puts in front of an amount. */
function currencyPrefix(currency: string): string {
  const zero = money(0, currency);
  return zero.endsWith("0") && zero.length > 1 ? zero.slice(0, -1) : `${currency.toUpperCase()} `;
}

function QuestionField({ q, currency, flow, disabled }: { q: Question; currency: string; flow: UseCreditLines; disabled: boolean }) {
  const t = useT();
  const id = fieldId(q.key);
  const bad = flow.badField === q.key;
  const value = flow.answers[q.key];
  const text = typeof value === "string" ? value : "";
  const hintId = q.hint ? `${id}-hint` : undefined;
  const hint = q.hint ? (
    <span id={hintId} className="text-muted-foreground text-xs">
      {q.hint}
    </span>
  ) : null;

  if (q.kind === "boolean") {
    // MESITA-6029: one Tab stop and the arrow keys, as a radiogroup keeps them.
    const yesNo = [true, false] as const;
    const checked = typeof value === "boolean" ? value : null;
    const stop = rovingStop(yesNo, checked);
    return (
      <div className="flex flex-col gap-1.5" data-credit-question={q.key}>
        <span id={`${id}-label`} className={cn("font-medium", bad && "text-destructive")}>
          {q.label}
        </span>
        <div
          className="flex gap-2"
          role="radiogroup"
          aria-labelledby={`${id}-label`}
          aria-invalid={bad || undefined}
          onKeyDown={(e) => {
            if (!disabled) onRovingKey(e, yesNo, checked, (o) => flow.answer(q.key, o));
          }}
        >
          {yesNo.map((option) => (
            <button
              key={String(option)}
              id={option ? id : undefined}
              type="button"
              role="radio"
              aria-checked={value === option}
              tabIndex={option === stop ? 0 : -1}
              disabled={disabled}
              className={cn(PILL_BUTTON_CLASS, "h-10 px-4 text-sm", value === option ? "" : QUIET)}
              onClick={() => flow.answer(q.key, option)}
            >
              {option ? "Yes" : "No"}
            </button>
          ))}
        </div>
        {hint}
      </div>
    );
  }

  const shared = { id, disabled, "aria-invalid": bad || undefined, "aria-describedby": hintId };
  const moneyField = isMoneyQuestion(q);
  return (
    <label htmlFor={id} className="flex flex-col gap-1.5" data-credit-question={q.key}>
      <span className={cn("font-medium", bad && "text-destructive")}>{q.label}</span>
      {q.kind === "choice" ? (
        <select {...shared} className={cn(FIELD, bad && BAD)} value={text} onChange={(e) => flow.answer(q.key, e.target.value)}>
          <option value="" disabled>
            {t("credit.pickOne")}
          </option>
          {q.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : q.kind === "integer" ? (
        <span className="relative block">
          {moneyField ? (
            <span className="text-muted-foreground pointer-events-none absolute inset-y-0 left-3 flex items-center" aria-hidden data-credit-currency>
              {currencyPrefix(currency)}
            </span>
          ) : null}
          <input
            {...shared}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            aria-label={moneyField ? `${q.label}, in ${currency.toUpperCase()}` : undefined}
            className={cn(FIELD, "tabular-nums", moneyField && "pl-14", bad && BAD)}
            value={text}
            onChange={(e) => flow.answer(q.key, digitsOnly(e.target.value, q.min < 0))}
          />
        </span>
      ) : (
        <input
          {...shared}
          type="text"
          autoComplete="off"
          maxLength={q.max}
          className={cn(FIELD, bad && BAD)}
          value={text}
          onChange={(e) => flow.answer(q.key, e.target.value)}
        />
      )}
      {hint}
    </label>
  );
}

/** The unsigned Credit Account, signed by "Sign and send" before the request. */
export type SignFirst = {
  /** The agreement's text; null when it could not be read (then no sending). */
  text: string | null;
  /** Signs it: null when signed, else the server's sentence. */
  sign: () => Promise<string | null>;
  /** After the request went out with a fresh signature. */
  onSigned: () => void;
};

export function CreditLineRequestDialog({
  catalog,
  currency,
  flow,
  account,
}: {
  catalog: CreditLineCatalog;
  currency: string;
  flow: UseCreditLines;
  account?: SignFirst;
}) {
  // MESITA-5849: open from the start when the terms changed since the
  // place's last signed line.
  const t = useT();
  const { language } = useLanguage();
  const box = useRef<HTMLDivElement>(null);
  const [showTerms, setShowTerms] = useState(flow.termsChanged);
  const [showAccount, setShowAccount] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signError, setSignError] = useState<string | null>(null);
  const firstChip = useRef<HTMLButtonElement>(null);
  const sending = flow.busy === "send" || signing;
  // The only block "Sign and send" itself clears: the unsigned Credit Account.
  const canRequest = catalog.can_request || (!!account && catalog.blocked_by === "needs_contract");

  async function signAndSend() {
    setSignError(null);
    if (account) {
      setSigning(true);
      const refused = await account.sign();
      setSigning(false);
      if (refused) return setSignError(refused);
    }
    await flow.send();
    if (account) account.onSigned();
  }
  const option = catalog.options.find((o) => o.usd_cents === flow.usd) ?? null;
  const optionOpen = option !== null && sizeOpen(option);
  const closed = catalog.options.filter((o) => !sizeOpen(o));
  const firstOpen = catalog.options.findIndex(sizeOpen);
  // The amount radiogroup's keys (MESITA-6029): sizes by their cents, only open ones pickable.
  const sizes = catalog.options.map((o) => o.usd_cents);
  const openSize = (cents: number) => catalog.options.some((o) => o.usd_cents === cents && sizeOpen(o));
  const sizeStop = rovingStop(sizes, flow.usd, openSize);
  const questions = catalog.questionnaire?.questions ?? [];

  // Focus the first amount on open; give focus back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstChip.current?.focus();
    return () => opener?.focus();
  }, []);

  // A refused answer: bring its question into view and put the cursor on it,
  // again on every refusal (MESITA-5849), not only when the field changes.
  useEffect(() => {
    if (!flow.badField) return;
    const el = document.getElementById(fieldId(flow.badField));
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }, [flow.badField, flow.badFieldTick]);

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
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation" onClick={close}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="credit-request-title"
        className="bg-background flex max-h-[90dvh] w-full max-w-md flex-col gap-4 rounded-2xl p-5 text-sm shadow-xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
        data-credit-request-box
      >
        <h2 id="credit-request-title" className="text-base font-semibold">
          Request a credit line
        </h2>
        <div className="-mx-5 -my-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 py-1 sm:-mx-6 sm:px-6" data-credit-request-body>
          <div
            className="flex flex-wrap gap-2"
            role="radiogroup"
            aria-label="Amount"
            // MESITA-6029: one Tab stop and the arrow keys over the open sizes.
            onKeyDown={(e) => {
              if (!sending) onRovingKey(e, sizes, flow.usd, flow.pick, openSize);
            }}
          >
            {catalog.options.map((o, i) => {
              const open = sizeOpen(o);
              return (
                <button
                  key={o.usd_cents}
                  ref={i === firstOpen ? firstChip : undefined}
                  type="button"
                  role="radio"
                  aria-checked={flow.usd === o.usd_cents}
                  tabIndex={o.usd_cents === sizeStop ? 0 : -1}
                  aria-describedby={open ? undefined : `credit-size-${o.usd_cents}`}
                  disabled={sending || !open}
                  data-credit-size={o.usd_cents}
                  data-credit-size-open={open}
                  className={cn(PILL_BUTTON_CLASS, "h-10 px-3.5 text-sm", flow.usd === o.usd_cents ? "" : QUIET, !open && "cursor-not-allowed line-through disabled:opacity-40")}
                  onClick={() => flow.pick(o.usd_cents)}
                >
                  {money(o.usd_cents, "USD")}
                </button>
              );
            })}
          </div>
          {closed.length > 0 ? (
            <ul className="text-muted-foreground -mt-2 flex flex-col gap-0.5 text-xs" data-credit-sizes-closed>
              {closed.map((o) => {
                const why = closedReason(o);
                return (
                  <li key={o.usd_cents} id={`credit-size-${o.usd_cents}`}>
                    {t(why.key, why.values)}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {catalog.fx ? (
            option && optionOpen ? (
              <div data-credit-preview>
                <p className="text-base font-semibold">{`= ${money(option.local_cents, currency)}`}</p>
                {catalog.fx.source === "identity" ? null : (
                  <p className="text-muted-foreground">{t("credit.rateFrozen", { rate: Number(catalog.fx.rate).toFixed(4), currency, date: shortDay(catalog.fx.rate_date, language) })}</p>
                )}
              </div>
            ) : (
              <p className="text-muted-foreground">{t("credit.pickAmount")}</p>
            )
          ) : (
            <p className={cn(ERROR_BOX_CLASS, "text-sm")}>{catalog.fx_error?.error ?? t("credit.fxError")}</p>
          )}
          {questions.length > 0 ? (
            <fieldset className="border-border flex flex-col gap-4 border-t pt-4" data-credit-questionnaire>
              <legend className="sr-only">About your business</legend>
              <p className="text-muted-foreground">{t("credit.aboutBusiness")}</p>
              {questions.map((q) => (
                <QuestionField key={q.key} q={q} currency={currency} flow={flow} disabled={sending} />
              ))}
            </fieldset>
          ) : null}
          <p className="text-muted-foreground">
            {t("credit.fee", { today: bpsPct(catalog.fee.fee_bps) })}
          </p>
          {flow.termsChanged ? (
            <p className="bg-status-amber text-status-amber-foreground rounded-lg px-3 py-2" data-credit-terms-changed>
              {t("credit.termsChanged")}
            </p>
          ) : null}
          <button type="button" className={cn("min-h-11 self-start underline underline-offset-2", FOCUS_RING_CLASS)} aria-expanded={showTerms} onClick={() => setShowTerms((v) => !v)}>
            {showTerms ? "Hide terms" : "Read terms"}
          </button>
          {showTerms ? (
            <div className="bg-muted/40 border-border rounded-lg border p-3 text-xs break-words whitespace-pre-line" data-credit-terms>
              {catalog.terms.text}
            </div>
          ) : null}
          {account ? (
            <>
              <button type="button" className={cn("min-h-11 self-start underline underline-offset-2", FOCUS_RING_CLASS)} aria-expanded={showAccount} onClick={() => setShowAccount((v) => !v)}>
                {showAccount ? t("onboard.v5.hideAccount") : t("onboard.v5.readAccount")}
              </button>
              {showAccount && account.text ? (
                <div className="bg-muted/40 border-border rounded-lg border p-3 text-xs break-words whitespace-pre-line" data-credit-account-text>
                  {account.text}
                </div>
              ) : null}
            </>
          ) : null}
          <p className="text-muted-foreground break-words">{t("credit.signingAs", { name: catalog.signer.name ?? catalog.signer.email ?? "the owner" })}</p>
        </div>
        {/* The send button is off whenever the server would refuse: say why. */}
        {!canRequest ? (
          <p className="bg-status-amber text-status-amber-foreground rounded-lg px-3 py-2" data-credit-blocked={catalog.blocked_by ?? "unknown"}>
            {blockSentence(catalog.blocked_by, t) ?? t("credit.block.closed")}
          </p>
        ) : null}
        {signError ? (
          <p role="alert" className={cn(ERROR_BOX_CLASS, "text-sm break-words")} data-credit-account-error>
            {signError}
          </p>
        ) : null}
        {flow.dialogError ? (
          <p role="alert" className={cn(ERROR_BOX_CLASS, "text-sm break-words")} data-credit-request-limit={flow.dialogError === REQUEST_LIMIT || undefined}>
            {flow.dialogError === REQUEST_LIMIT ? limitSentence : flow.dialogError === TERMS_CHANGED ? t(TERMS_CHANGED) : flow.dialogError}
          </p>
        ) : null}
        {/* The foot: a rule above, and two buttons that share the width on a phone. */}
        <div className="border-border -mx-5 flex gap-2 border-t px-5 pt-4 sm:-mx-6 sm:justify-end sm:px-6">
          <button type="button" className={cn(PILL_BUTTON_CLASS, "h-10 flex-1 justify-center px-4 text-sm sm:flex-none", QUIET)} disabled={sending} onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className={cn(PILL_BUTTON_CLASS, "h-10 flex-1 justify-center px-4 text-sm sm:flex-none")}
            disabled={!option || !optionOpen || !catalog.fx || sending || !canRequest || (!!account && !account.text)}
            onClick={() => void signAndSend()}
          >
            {sending ? "Sending…" : account ? "Sign and send" : "Send request"}
          </button>
        </div>
      </div>
    </div>
  );
}
