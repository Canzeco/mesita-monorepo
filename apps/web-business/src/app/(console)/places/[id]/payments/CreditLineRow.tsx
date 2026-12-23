"use client";

// The Prepaid capacity row (the balance limit in the code) and, with `special`,
// the Future Sales capacity row (MESITA-7752), on Commerce › Account and inside
// setup's third step (`setup`): what the capacity is, one grey line, its status
// box and one button (`creditLineCase`). What guests hold
// of it is the bar's (./CreditBar), never said again here. `useCreditLines`
// owns the request and withdraw flow, for this row and for the onboarding step;
// the page owns the server snapshot and refetches it as one.

import { useState } from "react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { requestCreditLine, withdrawCreditLine } from "@/lib/api/credit";
import { afterSend, type CreditLineCatalog, type CreditLineRowCase, type CreditLineView } from "@/lib/credit-lines";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ConfirmDialog } from "@/components/ui/manage";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { ACCOUNT_ROW, SETUP_ROW, ACTION, CONTROLS, LABEL, QUIET } from "./rows";

const newRequestId = () => crypto.randomUUID();
/** The codes the dialog and page already explain; anything else gets an id
 *  so a report can be traced. */
const KNOWN = new Set(["pending_exists", "approved_waiting", "request_id_conflict", "amount_not_in_catalog", "limit_not_higher", "size_locked", "fx_unavailable", "fx_stale", "not_owner", "needs_contract", "currency_unsupported", "terms_changed", "request_limit", "kind_mismatch"]);

export type UseCreditLines = {
  busy: "send" | "withdraw" | null;
  usd: number | null;
  pick: (usdCents: number) => void;
  open: boolean;
  openDialog: () => void;
  cancel: () => void;
  dialogError: string | null;
  /** MESITA-5895: when dialogError is REQUEST_LIMIT, the day a slot frees
   *  (the server's retry_at); null otherwise. */
  limitRetryAt: string | null;
  /** MESITA-5849: counts the terms_changed refusals; each one opens the text. */
  termsRefusedTick: number;
  send: () => Promise<void>;
  withdraw: () => Promise<void>;
};

export function useCreditLines({
  placeId,
  lines,
  catalog,
  refetch,
  onPageError,
  special = false,
}: {
  placeId: string;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
  /** Refetch the page's payments; null when the read failed. */
  refetch: () => Promise<unknown | null>;
  onPageError: (message: string) => void;
  /** MESITA-7726: this flow is Future Sales capacity's. `lines` and `catalog` are
   *  then the special ones, and every door is told the kind. */
  special?: boolean;
}): UseCreditLines {
  const kind = special ? ("special" as const) : undefined;
  const t = useT();
  const [busy, setBusy] = useState<"send" | "withdraw" | null>(null);
  const [usd, setUsd] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [limitRetryAt, setLimitRetryAt] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  const [termsRefusedTick, setTermsRefusedTick] = useState(0);
  const pendingLine = lines.find((l) => l.state === "pending") ?? null;

  // A kept request id never meets a different amount (request_id_conflict).
  function pick(usdCents: number) {
    if (usdCents !== usd) setRequestId(newRequestId());
    setUsd(usdCents);
  }

  // One click: the first size open to the place is picked already.
  function openDialog() {
    setDialogError(null);
    setUsd(catalog?.options.find((o) => o.open)?.usd_cents ?? null);
    setOpen(true);
  }

  function cancel() {
    setOpen(false);
    setUsd(null);
    setRequestId(newRequestId());
  }

  async function send() {
    const option = catalog?.options.find((o) => o.usd_cents === usd) ?? null;
    if (!catalog || !option) return;
    setBusy("send");
    setDialogError(null);
    // MESITA-5849: the version of the text this dialog shows is the one accepted.
    const r = await attempt(requestCreditLine(placeId, requestId, option.usd_cents, catalog.terms.version, kind));
    setBusy(null);
    const next = afterSend(
      r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code, extra: "extra" in r ? r.extra : null },
      { usdCents: option.usd_cents, t, special },
    );
    if (next.openTerms) setTermsRefusedTick((n) => n + 1);
    const traced = (msg: string) => (!r.ok && (r.code === null || !KNOWN.has(r.code)) ? `${msg} (request ${requestId.slice(0, 8)})` : msg);
    if (next.newRequestId) setRequestId(newRequestId());
    if (next.close) {
      setOpen(false);
      setUsd(null);
    }
    setLimitRetryAt(next.limitRetryAt ?? null);
    if (next.dialogError) setDialogError(traced(next.dialogError));
    if (next.pageError) onPageError(traced(next.pageError));
    if (next.refresh) {
      const now = await refetch();
      if (!now && r.ok) onPageError(t("credit.savedReload"));
    }
  }

  async function withdraw() {
    if (!pendingLine) return;
    setBusy("withdraw");
    const r = await attempt(withdrawCreditLine(placeId, pendingLine.id, kind));
    setBusy(null);
    // The outcome of a failed withdraw is unknown: show what the server holds first.
    const now = await refetch();
    if (!r.ok) return onPageError(!r.code || !KNOWN.has(r.code) ? `${r.error} (line ${pendingLine.id.slice(0, 8)})` : r.error);
    if (!now) onPageError(t("credit.savedReload"));
  }

  return { busy, usd, pick, open, openDialog, cancel, dialogError, limitRetryAt, termsRefusedTick, send, withdraw };
}

export function CreditLineRow({
  rowCase,
  flow,
  special = false,
  setup = false,
}: {
  rowCase: CreditLineRowCase;
  flow: UseCreditLines;
  /** MESITA-7726: the Future Sales capacity row, with its own anchor and words. */
  special?: boolean;
  /** MESITA-7752: drawn inside setup's third step: the name over its words,
   *  and Future Sales capacity marked optional, its Request the quiet one. */
  setup?: boolean;
}) {
  const t = useT();
  // MESITA-6029: a withdraw asks first; a slip of the finger never pulls a request.
  const [askingWithdraw, setAskingWithdraw] = useState(false);
  const state = rowCase.state;
  // In setup the agreement is step 1, above, with its own button.
  const link = setup && rowCase.link?.href.startsWith("#") ? null : rowCase.link;
  const button =
    rowCase.action === "request" ? (
      <button type="button" className={cn(ACTION, setup && special && QUIET)} disabled={flow.busy !== null} onClick={flow.openDialog}>
        {t("commerce.label.request")}
      </button>
    ) : rowCase.action === "request_more" ? (
      <button type="button" className={cn(ACTION, QUIET)} disabled={flow.busy !== null} onClick={flow.openDialog}>
        {t("credit.bar.requestMore")}
      </button>
    ) : rowCase.action === "withdraw" ? (
      <button type="button" className={cn(ACTION, QUIET)} disabled={flow.busy !== null} onClick={() => setAskingWithdraw(true)}>
        {flow.busy === "withdraw" ? t("commerce.label.withdrawing") : t("commerce.label.withdraw")}
      </button>
    ) : null;
  const name = t(special ? "commerce.label.specialCapacity" : "commerce.label.balanceLimit");
  return (
    <li id={special ? "special-capacity" : "credit-lines"} className={setup ? SETUP_ROW : ACCOUNT_ROW} data-place-state={special ? "special_capacity" : "credit_lines"}>
      {setup ? null : <span className={LABEL}>{name}</span>}
      <div className="flex min-w-0 flex-col gap-2">
        <div>
          {setup ? (
            <h4 className="flex flex-wrap items-center gap-2 font-sans text-ds-subhead font-semibold">
              {name}
              {special ? <span className="text-muted-foreground text-ds-caption-1 font-normal">{t("commerce.label.optional")}</span> : null}
            </h4>
          ) : null}
          <p className="text-muted-foreground break-words">{t(special ? "credit.special.bar.sub" : "credit.bar.sub")}</p>
          <p className={cn("break-words", !rowCase.line && !link && "hidden")}>
            {rowCase.line}
            {link ? (
              <>
                {rowCase.line ? " " : null}
                <a className={cn("text-foreground font-medium underline underline-offset-2", FOCUS_RING_CLASS)} href={link.href}>
                  {link.label}
                </a>
              </>
            ) : null}
          </p>
          {/* MESITA-5604: the reason Mesita wrote when it did not approve. */}
          {rowCase.reason ? (
            <p className="bg-status-red text-status-red-foreground mt-2 rounded-lg px-3 py-2 text-ds-caption-1 break-words" data-credit-reason>
              {t("commerce.label.reason")}{" "}{rowCase.reason}
            </p>
          ) : null}
        </div>
      </div>
      <div className={CONTROLS}>
        {state ? (
          <span data-credit-state={state.label}>
            <StatusBox label={state.label} color={state.color} />
          </span>
        ) : null}
        {button}
      </div>
      <ConfirmDialog
        open={askingWithdraw}
        danger
        title={t("credit.withdrawTitle")}
        body={t("credit.withdrawConfirm")}
        confirmLabel={t("commerce.label.withdraw")}
        cancelLabel={t("commerce.label.keepIt")}
        onConfirm={() => {
          // The row says "Withdrawing…" and a failure lands on the page, as before.
          setAskingWithdraw(false);
          void flow.withdraw();
        }}
        onCancel={() => setAskingWithdraw(false)}
      />
    </li>
  );
}
