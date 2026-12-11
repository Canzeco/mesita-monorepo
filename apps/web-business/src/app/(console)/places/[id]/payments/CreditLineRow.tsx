"use client";

// Credit › Credit line (MESITA-5409, made one row in MESITA-5432; on its
// own Credit page since MESITA-5460). A place sells credit only up to the sum of its credit lines.
// The row is the third setup step: one grey line (which of the eight cases in
// `creditLineCase`), the room left as its value, one thin bar, one button.
// `useCreditLines` owns the request and withdraw flow; the page owns the
// server snapshot (limit, lines, catalog) and refetches it as one.

import { useState } from "react";
import { useLanguage, useT } from "@/i18n/useT";
import { GaugeIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { acceptCreditLine, requestCreditLine, withdrawCreditLine } from "@/lib/business-api";
import { acceptQuote, afterSend, money, termsChangedSinceLastLine, type CreditLineCatalog, type CreditLineRowCase, type CreditLineView } from "@/lib/credit-lines";
import { answersFromDraft, draftFromLast, refusedField, type AnswerDraft, type AnswerValue } from "@/lib/credit-questionnaire";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { ConfirmDialog } from "@/components/ui/manage";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { AcceptCreditLineDialog } from "./AcceptCreditLineDialog";
import { ACTION, CONTROLS, MARK, QUIET, ROW, STACK, STACK_TEXT, VALUE } from "./rows";

const newRequestId = () => crypto.randomUUID();
/** The codes the dialog and page already explain; anything else gets an id
 *  so a report can be traced. */
const KNOWN = new Set(["rate_changed", "pending_exists", "request_id_conflict", "amount_not_in_catalog", "fx_unavailable", "fx_stale", "not_owner", "stripe_not_charging", "needs_contract", "currency_unsupported", "bad_questionnaire", "terms_changed", "size_locked", "request_limit", "accept_pending", "not_approved", "currency_mismatch"]);

export type UseCreditLines = {
  /** The page's open time: "recent" is measured against it, never the clock. */
  openedAt: number;
  busy: "send" | "withdraw" | "accept" | null;
  usd: number | null;
  pick: (usdCents: number) => void;
  open: boolean;
  openDialog: () => void;
  cancel: () => void;
  dialogError: string | null;
  /** MESITA-5895: when dialogError is REQUEST_LIMIT, the day a slot frees
   *  (the server's retry_at); null otherwise. */
  limitRetryAt: string | null;
  /** MESITA-5646: the questionnaire as typed so far, by question key. */
  answers: AnswerDraft;
  answer: (key: string, value: string | boolean) => void;
  /** The question the last refusal points at; cleared when it is edited. */
  badField: string | null;
  /** MESITA-5849: counts every refusal that points at a question, so a
   *  second send with the same question blank brings it into view again. */
  badFieldTick: number;
  /** MESITA-5849: the terms changed since the place's last signed line. */
  termsChanged: boolean;
  /** MESITA-5849: counts the terms_changed refusals; each one opens the text. */
  termsRefusedTick: number;
  send: () => Promise<void>;
  withdraw: () => Promise<void>;
  /** MESITA-6751: the approved line waiting for the owner, or null. */
  toAccept: CreditLineView | null;
  /** The accept dialog: open, its error, and the owner's one click. */
  accepting: boolean;
  acceptError: string | null;
  askAccept: () => void;
  cancelAccept: () => void;
  accept: () => Promise<void>;
};

export function useCreditLines({
  placeId,
  lines,
  catalog,
  refetch,
  onPageError,
}: {
  placeId: string;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
  /** Refetch the page's payments; null when the read failed. */
  refetch: () => Promise<unknown | null>;
  onPageError: (message: string) => void;
}): UseCreditLines {
  const t = useT();
  const { language } = useLanguage();
  const [openedAt] = useState(() => Date.now());
  const [busy, setBusy] = useState<"send" | "withdraw" | "accept" | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [usd, setUsd] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [limitRetryAt, setLimitRetryAt] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(newRequestId);
  // MESITA-5646: null until the dialog first opens; then what the owner
  // typed, kept through a close so a stray click outside the box loses
  // nothing. A sent request clears it: the next one opens on the answers
  // just stored.
  const [draft, setDraft] = useState<AnswerDraft | null>(null);
  const [badField, setBadField] = useState<string | null>(null);
  const [badFieldTick, setBadFieldTick] = useState(0);
  const [termsRefusedTick, setTermsRefusedTick] = useState(0);
  const termsChanged = termsChangedSinceLastLine(lines, catalog);
  const pendingLine = lines.find((l) => l.state === "pending") ?? null;
  const toAccept = lines.find((l) => l.state === "to_accept") ?? null;

  // A kept request id never meets a different amount (request_id_conflict).
  function pick(usdCents: number) {
    if (usdCents !== usd) setRequestId(newRequestId());
    setUsd(usdCents);
  }

  // Nor a different answer: the answers are part of the signed request.
  // MESITA-5849: a functional update, so two answers set in one tick
  // (autofill) both survive.
  function answer(key: string, value: string | boolean) {
    if ((draft ?? {})[key] === value) return;
    setDraft((d) => ({ ...(d ?? {}), [key]: value }));
    setRequestId(newRequestId());
    if (badField === key) {
      setBadField(null);
      setDialogError(null);
    }
  }

  function openDialog() {
    setDialogError(null);
    setBadField(null);
    if (draft === null && catalog?.questionnaire) setDraft(draftFromLast(catalog.questionnaire));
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
    // The questions the server sent, answered; none from an older server.
    const questions = catalog.questionnaire?.questions ?? [];
    let questionnaire: Record<string, AnswerValue> | null = null;
    if (questions.length > 0) {
      const built = answersFromDraft(questions, draft ?? {}, {
        blank: (label) => t("credit.answerBlank", { label }),
        whole: (label) => t("credit.answerWhole", { label }),
      });
      if (!built.ok) {
        setBadField(built.field);
        setBadFieldTick((n) => n + 1);
        setDialogError(built.error);
        return;
      }
      questionnaire = built.answers;
    }
    setBusy("send");
    setDialogError(null);
    setBadField(null);
    // MESITA-5849: the version of the text this dialog shows is the one signed.
    const r = await attempt(requestCreditLine(placeId, requestId, option.usd_cents, catalog.fx?.rate_date ?? null, catalog.terms.version, questionnaire, language));
    setBusy(null);
    if (!r.ok && r.code === "bad_questionnaire") {
      setBadField(refusedField("extra" in r ? r.extra : null, questions));
      setBadFieldTick((n) => n + 1);
    }
    const next = afterSend(
      r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code, extra: "extra" in r ? r.extra : null },
      questions.map((q) => q.key),
      { usdCents: option.usd_cents, t },
    );
    if (next.openTerms) setTermsRefusedTick((n) => n + 1);
    const traced = (msg: string) => (!r.ok && (r.code === null || !KNOWN.has(r.code)) ? `${msg} (request ${requestId.slice(0, 8)})` : msg);
    if (next.newRequestId) setRequestId(newRequestId());
    if (next.close) {
      setOpen(false);
      setUsd(null);
    }
    if (r.ok) setDraft(null);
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
    const r = await attempt(withdrawCreditLine(placeId, pendingLine.id));
    setBusy(null);
    // The outcome of a failed withdraw is unknown: show what the server holds first.
    const now = await refetch();
    if (!r.ok) return onPageError(!r.code || !KNOWN.has(r.code) ? `${r.error} (line ${pendingLine.id.slice(0, 8)})` : r.error);
    if (!now) onPageError(t("credit.savedReload"));
  }

  // MESITA-6751: the owner's one recorded click. A rate of another day
  // (rate_changed) refetches the page so the dialog shows the new amount,
  // and waits for a new click: nothing is accepted by itself.
  async function accept() {
    const quote = toAccept ? acceptQuote(toAccept, catalog) : null;
    if (!toAccept || !quote) return;
    setBusy("accept");
    setAcceptError(null);
    const r = await attempt(acceptCreditLine(placeId, toAccept.id, quote.rate_date, quote.terms_version));
    setBusy(null);
    if (r.ok) {
      setAccepting(false);
      const now = await refetch();
      if (!now) onPageError(t("credit.savedReload"));
      return;
    }
    if (r.code === "rate_changed" || r.code === "terms_changed" || r.code === null) await refetch();
    setAcceptError(r.code === "rate_changed" ? t("credit.accept.rateChanged") : !r.code || !KNOWN.has(r.code) ? `${r.error} (line ${toAccept.id.slice(0, 8)})` : r.error);
  }

  return {
    toAccept, accepting, acceptError, accept,
    askAccept: () => {
      setAcceptError(null);
      setAccepting(true);
    },
    cancelAccept: () => setAccepting(false),
    openedAt, busy, usd, pick, open, openDialog, cancel, dialogError, limitRetryAt, answers: draft ?? {}, answer,
    badField, badFieldTick, termsChanged, termsRefusedTick, send, withdraw,
  };
}

/** One bar across the whole limit: a segment per live line, oldest first,
 *  used filling ink from the left, a red cap past the limit. */
function Bar({ lines, limitCents, outstandingCents }: { lines: CreditLineView[]; limitCents: number; outstandingCents: number }) {
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  // Past the 20th line the rest is one segment.
  const shown = live.length > 20
    ? [...live.slice(0, 19), live.slice(19).reduce((s, l) => ({ ...s, local_cents: s.local_cents + l.local_cents, used_cents: s.used_cents + l.used_cents }))]
    : live;
  const over = Math.max(outstandingCents - limitCents, 0);
  return (
    <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
      {shown.map((l) => (
        <div key={l.id} className="bg-muted min-w-1 overflow-hidden" style={{ flexGrow: l.local_cents, flexBasis: 0 }}>
          <div className="bg-foreground h-full" style={{ width: `${l.local_cents > 0 ? Math.min(100, (l.used_cents / l.local_cents) * 100) : 0}%` }} />
        </div>
      ))}
      {over > 0 ? <div className="bg-destructive min-w-1" style={{ flexGrow: over, flexBasis: 0 }} /> : null}
    </div>
  );
}

/** The row's state in one status box (MESITA-5802): a request waiting on
 *  Mesita is Pending (the catalog's amber), a live limit is Live (green), the
 *  last request turned down is Not approved (red), a step still missing is
 *  Not available (grey). Read from the row's case and the lines; it decides
 *  nothing. */
function rowState(rowCase: CreditLineRowCase, lines: CreditLineView[]): { label: string; color: StatusColor } | null {
  const pending = lines.some((l) => l.state === "pending");
  const toAccept = lines.some((l) => l.state === "to_accept");
  const live = lines.some((l) => l.state === "live");
  const lastSigned = lines
    .filter((l) => l.kind === "signed")
    .sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0];
  if (rowCase.case === 2 || rowCase.case === 3 || rowCase.case === 4) return { label: "Not available", color: "grey" };
  if (toAccept && (rowCase.case === 6 || rowCase.case === 8)) return { label: "Approved", color: "amber" };
  if (pending && (rowCase.case === 6 || rowCase.case === 8)) return { label: "Pending", color: "amber" };
  if (rowCase.case === 7 && lastSigned?.state === "rejected") return { label: "Not approved", color: "red" };
  if (live && (rowCase.case === 5 || rowCase.case === 8)) return { label: "Live", color: "green" };
  return null;
}

export function CreditLineRow({
  rowCase,
  lines,
  limit,
  room,
  currency,
  flow,
  catalog,
  mark = true,
}: {
  rowCase: CreditLineRowCase;
  lines: CreditLineView[];
  limit: { limit_cents: number | null; outstanding_cents: number } | null;
  /** headline(limit, outstanding) when the limit is readable and a line is live. */
  room: { over: boolean; cents: number } | null;
  currency: string;
  flow: UseCreditLines;
  /** The catalog the page read: today's rate, for the accept dialog (MESITA-6751). */
  catalog: CreditLineCatalog | null;
  /** The 36px tile; off when the row sits in the Credits card under its own header. */
  mark?: boolean;
}) {
  const t = useT();
  // MESITA-6029: a withdraw asks first; a slip of the finger never pulls a request.
  const [askingWithdraw, setAskingWithdraw] = useState(false);
  const value = room ? (room.over ? t("offers.creditOver", { amount: money(room.cents, currency) }) : t("offers.creditLeft", { amount: money(room.cents, currency) })) : null;
  const state = rowState(rowCase, lines);
  const button =
    rowCase.action === "request" ? (
      <button type="button" className={ACTION} disabled={flow.busy !== null} onClick={flow.openDialog}>
        Request
      </button>
    ) : rowCase.action === "request_more" ? (
      <button type="button" className={cn(ACTION, QUIET)} disabled={flow.busy !== null} onClick={flow.openDialog}>
        Request more
      </button>
    ) : rowCase.action === "accept" ? (
      <button type="button" className={ACTION} disabled={flow.busy !== null} onClick={flow.askAccept} data-credit-accept-open>
        {flow.busy === "accept" ? "Accepting…" : "Accept"}
      </button>
    ) : rowCase.action === "withdraw" ? (
      <button type="button" className={cn(ACTION, QUIET)} disabled={flow.busy !== null} onClick={() => setAskingWithdraw(true)}>
        {flow.busy === "withdraw" ? "Withdrawing…" : "Withdraw"}
      </button>
    ) : null;
  return (
    <li id="credit-lines" className={cn(ROW, STACK)} data-place-state="credit_lines" data-credit-case={rowCase.case}>
      <div className={cn("flex items-center gap-4", STACK_TEXT)}>
        {mark ? (
          <span className={MARK}>
            <GaugeIcon size={20} weight="bold" aria-hidden />
          </span>
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div>
            <p className="font-medium">Credit line</p>
            {/* Case 1 is a failed read: the destructive tone, not grey. */}
            <p className={cn("break-words", rowCase.case === 1 ? "text-destructive" : "text-muted-foreground")}>
              {rowCase.line}
              {rowCase.link ? (
                <>
                  {rowCase.line ? " " : null}
                  <a className={cn("text-foreground font-medium underline underline-offset-2", FOCUS_RING_CLASS)} href={rowCase.link.href}>
                    {rowCase.link.label}
                  </a>
                </>
              ) : null}
            </p>
            {/* MESITA-5604: the reason Mesita wrote when it did not approve. */}
            {rowCase.reason ? (
              <p className="bg-status-red text-status-red-foreground mt-2 rounded-lg px-3 py-2 text-xs break-words" data-credit-reason>
                Reason: {rowCase.reason}
              </p>
            ) : null}
          </div>
          {room && limit?.limit_cents != null ? <Bar lines={lines} limitCents={limit.limit_cents} outstandingCents={limit.outstanding_cents} /> : null}
        </div>
      </div>
      <div className={CONTROLS}>
        <div className="flex min-w-0 flex-col items-start gap-1 sm:items-end">
          {state ? (
            <span data-credit-state={state.label}>
              <StatusBox label={state.label} color={state.color} />
            </span>
          ) : null}
          {value ? (
            <p className={cn(VALUE, "text-left sm:text-right", room?.over && "text-destructive")} data-credit-value>
              {value}
            </p>
          ) : state ? null : (
            <p className={cn(VALUE, "text-muted-foreground")} data-credit-value>
              —
            </p>
          )}
        </div>
        {button}
      </div>
      <AcceptCreditLineDialog
        line={flow.toAccept}
        catalog={catalog}
        open={flow.accepting}
        busy={flow.busy === "accept"}
        error={flow.acceptError}
        onConfirm={() => void flow.accept()}
        onCancel={flow.cancelAccept}
      />
      <ConfirmDialog
        open={askingWithdraw}
        danger
        title={t("credit.withdrawTitle")}
        body={t("credit.withdrawConfirm")}
        confirmLabel="Withdraw"
        cancelLabel="Keep it"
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
