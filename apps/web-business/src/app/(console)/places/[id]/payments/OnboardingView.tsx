"use client";

// Payments' first view (MESITA-6353, Pato 2026-12-08: "a short, persuasive
// sequence of steps built to get the owner through onboarding"): what a place
// that is not onboarded sees on Payments, and nothing else. It replaced the
// Onboard page (MESITA-5597), whose three steps it keeps.
// THE LOOK (MESITA-6713, board V5-Setup, Pato 2026-12-11): a title, "Three
// steps, then your payments switch on.", the three steps, then "Your payments
// switch on": the onboarded view's Switches table (./SwitchesTable) with
// every switch locked until step 3 is approved. Its prices and fees are the
// server's, never typed here. The plum How-it-works card and the progress
// strip are gone.
//   1 Connect Stripe            openStripe (./StripeRow)
//   2 Sign the Credit Account   the Sign dialog (./AgreementRow)
//   3 Request a credit line     ./CreditLineRequestDialog (./CreditLineRow's flow)
// EVERY LOCK IS THE SERVER'S: a step's state comes from the onboarding state
// business-place-get derives (`onboardSteps`), and the server repeats each
// lock when the step is tried (MESITA-5577); its refusal is shown as it says
// it. A step the server could not read is "unknown": it offers nothing.
// After a signature the page asks the server again (router.refresh); it never
// opens the next step by its own guess.
// THE SWITCH: the last step is Mesita's approval, made in Admin. While a
// request waits, the page reads the lines again when the owner comes back to
// the tab and once a minute while it is in view; when a line is approved it
// calls router.refresh(), and Payments (./page) draws the management view in
// place of this one, with no reload.
// THE TIMELINE (MESITA-6730, Pato on the first cut: "a ton of information,
// it looks dirty — do it as we agreed"): the board one to one. A rail of
// circles down the left; only the step asking for something now is a card
// (wine border, "STEP n OF 3", its title, one line, one button); every other
// step is its title and one line; a done step wears a dark tick. No nested
// rows, no status boxes, no repeated sentence.
// Explanations read in the owner's language (the `onboard` catalog keys);
// product names, status words and buttons stay English (MESITA-5825).

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TestBand } from "@mesita/place-profile";
import { CheckIcon, InfoIcon, LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { accountCopy, openStripe } from "./StripeRow";
import { useCreditLines } from "./CreditLineRow";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { AgreementDialog, useAgreement } from "./AgreementRow";
import { PAYMENT_NAMES, type SwitchRow, SwitchesTable } from "./SwitchesTable";
import { voucherSwitchRows } from "./PaymentsPanel";
import type { CreditLineCatalog, CreditLineView } from "@/lib/credit-lines";
import { onboardSteps, type OnboardingState, type OnboardSteps, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { getPlacePayments, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";

/** The board's wine (#940543), the one colour on the page. */
const WINE = "#940543";
const BUTTON = cn(
  "inline-flex h-12 shrink-0 items-center rounded-full px-6 text-base font-semibold text-paper transition hover:opacity-90 disabled:opacity-50",
  FOCUS_RING_CLASS,
);
const CIRCLE = "flex size-10 shrink-0 items-center justify-center rounded-full font-bold tabular-nums";

const STEPS = [
  { n: 1, key: "stripe", title: "Connect Stripe" },
  { n: 2, key: "account", title: "Sign the Credit Account" },
  { n: 3, key: "line", title: "Request a credit line" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

/** The step that asks for something now: the first one not done, unless it
 *  is locked or unread (then nothing on the page is the owner's to do). */
function currentStep(steps: OnboardSteps): StepKey | null {
  for (const s of STEPS) {
    const status = steps[s.key];
    if (status === "done") continue;
    return status === "open" || status === "review" || status === "rejected" ? s.key : null;
  }
  return null;
}

/** One row of the timeline: its circle on the rail, then its body. */
function Step({ mark, last = false, children, n, status }: { mark: ReactNode; last?: boolean; children: ReactNode; n?: number; status?: StepStatus }) {
  return (
    <li className="flex gap-5" data-onboard-step={n} data-onboard-status={status}>
      <div aria-hidden className="flex w-10 flex-none flex-col items-center">
        {mark}
        {last ? null : <span className="w-0.5 flex-1 bg-border" />}
      </div>
      <div className={cn("min-w-0 flex-1", last ? "pt-2" : "pb-6")}>{children}</div>
    </li>
  );
}

/** While a request waits on Mesita, ask again when the owner comes back to
 *  the tab, and once a minute while it is in view (MESITA-6353). */
const WATCH_MS = 60_000;

export function OnboardingView({
  placeId,
  onboarding,
  initial,
  back,
  bids = false,
}: {
  placeId: string;
  /** The `bids` flag: the Bid row in the locked Switches table. */
  bids?: boolean;
  /** The server's onboarding state; fresh after each router.refresh(). */
  onboarding: OnboardingState;
  initial: PlacePayments;
  back: "return" | "refresh" | null;
}) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const currency = initial.currency ?? "MXN";
  const { account, can_edit: canEdit, test_mode: testMode } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(back === "refresh" ? t("onboard.stripeExpired") : null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  const steps = onboardSteps(onboarding, lines);
  const current = currentStep(steps);

  async function stripe() {
    setOpening(true);
    setError(null);
    const r = await openStripe(placeId, account, "payments");
    if (!r.ok) {
      setOpening(false);
      return setError(r.error);
    }
    window.location.assign(r.data.url);
  }

  const agreement = useAgreement({
    placeId,
    onError: setError,
    onSigned: (now) => {
      setContract(now);
      void refetch();
      // The next step opens when the server says this one is done.
      router.refresh();
    },
    // MESITA-6029: no answer; the server's read says whether it signed.
    onUnknown: () => {
      void refetch().then((now) => {
        if (!now?.contract?.signed) return;
        setError(null);
        router.refresh();
      });
    },
  });

  const live = lines.some((l) => l.state === "live");
  const waiting = lines.some((l) => l.state === "pending");
  // THE SWITCH (MESITA-6353): Mesita approves in Admin, so the answer comes
  // from elsewhere. While a request waits, read the lines again on focus and
  // once a minute in view; a live line means the place is onboarded, and the
  // server's next read of the page draws the management view.
  useEffect(() => {
    if (!waiting) return;
    const check = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    const timer = window.setInterval(check, WATCH_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
    // refetch is this render's; the effect only needs to run while one waits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);
  useEffect(() => {
    if (live) router.refresh();
  }, [live, router]);
  const flow = useCreditLines({ placeId, lines, catalog, refetch, onPageError: setError });

  // Each step's one line, by its state.
  const stripeCopy = accountCopy(account);
  const say: Record<StepKey, string> = {
    stripe:
      steps.stripe === "done"
        ? t("onboard.v5.stripeDone")
        : steps.stripe === "unknown"
          ? t("onboard.stripe.unknown")
          : back === "return"
            ? t("onboard.stripeChecking")
            : account.state === "none"
              ? t("onboard.v5.stripeOpen")
              : t(stripeCopy.line, { count: stripeCopy.count ?? 0 }),
    account:
      steps.account === "done"
        ? t("onboard.v5.accountDone")
        : steps.account === "unknown"
          ? t("onboard.account.unknown")
          : steps.account === "open"
            ? t("onboard.v5.accountOpen")
            : t("onboard.v5.accountLocked"),
    line:
      steps.line === "done"
        ? t("onboard.v5.lineDone")
        : steps.line === "review"
          ? t("onboard.v5.lineReview")
          : steps.line === "rejected"
            ? steps.rejection
              ? t("credit.decisionReason", { reason: steps.rejection })
              : t("credit.decisionNoReason")
            : steps.line === "unknown"
              ? t("onboard.line.unknown")
              : t("onboard.v5.lineOpen"),
  };
  // The current step's one button.
  const action: Record<StepKey, ReactNode> = {
    stripe: (
      <button type="button" className={BUTTON} style={{ background: WINE }} disabled={!canEdit || opening} onClick={() => void stripe()}>
        {opening ? "Opening…" : (stripeCopy.button ?? "Connect Stripe")}
      </button>
    ),
    account: (
      <button type="button" className={BUTTON} style={{ background: WINE }} disabled={!canEdit || agreement.signing} onClick={agreement.open}>
        Sign
      </button>
    ),
    line:
      steps.line === "review" ? null : (
        <button type="button" className={BUTTON} style={{ background: WINE }} disabled={!canEdit || !catalog || flow.busy !== null} onClick={flow.openDialog}>
          {steps.line === "rejected" ? "Request again" : "Request"}
        </button>
      ),
  };

  const rates = initial.fee_rates;
  const previewRows: SwitchRow[] = [
    { key: "pay_cards", kind: "bill", name: PAYMENT_NAMES.bill, explanation: t("offers.explainBill"), feeBps: rates?.bill_bps ?? null, on: false, locked: true },
    ...voucherSwitchRows(initial, t).map((v): SwitchRow => ({ ...v, kind: "voucher", feeBps: rates?.voucher_bps ?? initial.fee_bps ?? null, on: false, locked: true })),
    ...(bids ? [{ key: "bids", kind: "bid" as const, name: PAYMENT_NAMES.bid, explanation: t("offers.explainBid"), feeBps: rates?.bid_bps ?? null, on: false, locked: true }] : []),
  ];

  return (
    <div className="flex flex-col gap-7">
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}
      {!canEdit ? (
        <p className="bg-muted text-muted-foreground flex items-start gap-2 rounded-2xl px-5 py-3 text-sm sm:px-6" data-onboard-owner-only>
          <InfoIcon size={18} weight="bold" className="mt-px shrink-0" aria-hidden />
          <span>{t("onboard.ownerOnly")}</span>
        </p>
      ) : null}

      <h2 className="font-sans text-2xl leading-tight font-bold tracking-[-0.02em] text-pretty" data-onboard-title>
        {t("offers.setupTitle")}
      </h2>

      <ol className="flex flex-col">
        {STEPS.map(({ n, key, title }) => {
          const status = steps[key];
          const done = status === "done";
          const now = key === current;
          const mark = done ? (
            <span className={cn(CIRCLE, "bg-foreground text-paper")}>
              <CheckIcon size={18} weight="bold" />
            </span>
          ) : now ? (
            <span className={cn(CIRCLE, "text-white")} style={{ background: WINE }}>
              {n}
            </span>
          ) : (
            <span className={cn(CIRCLE, "text-muted-foreground border-2 border-border bg-white")}>{n}</span>
          );
          return (
            <Step key={key} n={n} status={status} mark={mark}>
              <div id={`onboard-step-${n}`} className="scroll-mt-24">
                {now ? (
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-4 rounded-[20px] border-2 bg-white px-7 py-[22px]" style={{ borderColor: WINE }}>
                    <div className="min-w-0 flex-[1_1_360px]">
                      <span className="text-xs font-bold" style={{ color: WINE }}>
                        STEP {n} OF 3
                      </span>
                      <h2 className="mt-1 font-sans text-xl font-semibold">{title}</h2>
                      <p className="mt-1.5 text-base leading-normal text-foreground/80">{say[key]}</p>
                    </div>
                    {action[key]}
                  </div>
                ) : (
                  <div className="pt-2">
                    <h2 className={cn("font-sans text-lg font-semibold", done ? "text-foreground" : "text-foreground/80")}>
                      <span className="sr-only">Step {n}: </span>
                      {title}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">{say[key]}</p>
                  </div>
                )}
              </div>
            </Step>
          );
        })}
        <Step
          last
          mark={
            <span className={cn(CIRCLE, "bg-foreground text-paper")}>
              <CheckIcon size={18} weight="bold" />
            </span>
          }
        >
          <div className="flex flex-col gap-3.5" data-onboard-switches>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 className="font-sans text-lg font-semibold">{t("offers.setupFinal")}</h2>
              <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <LockSimpleIcon size={14} weight="bold" aria-hidden />
                {t("offers.lockedUntil")}
              </span>
            </div>
            <div className="overflow-hidden rounded-2xl border border-border bg-white">
              <SwitchesTable rows={previewRows} preview />
            </div>
            <p className="text-sm text-muted-foreground">{t("offers.setupFine")}</p>
          </div>
        </Step>
      </ol>

      <AgreementDialog contract={contract} currency={currency} flow={agreement} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} flow={flow} /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-sm")}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
