"use client";

// Payments' first view (MESITA-6353, Pato 2026-12-08: "a short, persuasive
// sequence of steps built to get the owner through onboarding"): what a place
// that is not onboarded sees on Payments, and nothing else. It replaced the
// Onboard page (MESITA-5597), whose three steps it keeps.
// THREE STEPS (MESITA-6736, Pato 2026-12-11: "hide payments switch on in
// onboarding… try to simplify… Create Stripe Account, Create Credits
// Account, Turn On Payments"): a title, then
//   1 Create Stripe account       openStripe (./StripeRow)
//   2 Open your Credits account   ONE dialog (./CreditLineRequestDialog): the
//                                 Credit Account and the credit line, signed
//                                 together. "Sign and send" signs the Credit
//                                 Account first when it is not signed yet,
//                                 then sends the request; the server keeps
//                                 that order (needs_contract) either way.
//   3 Turn on payments            no button here: Mesita's approval makes the
//                                 place onboarded and Payments then draws the
//                                 Switches (./page). The locked Switches
//                                 preview is gone from setup.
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
import { CheckIcon, InfoIcon } from "@phosphor-icons/react/dist/ssr";
import { accountCopy, openStripe } from "./StripeRow";
import { useCreditLines } from "./CreditLineRow";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { AcceptCreditLineDialog } from "./AcceptCreditLineDialog";
import { money, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { onboardSteps, type OnboardingState, type OnboardSteps, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { getPlacePayments, signLoyaltyCardsContract, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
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
  { n: 1, key: "stripe", title: "Create Stripe account" },
  { n: 2, key: "credits", title: "Open your Credits account" },
  { n: 3, key: "payments", title: "Turn on payments" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];
type Three = Record<StepKey, StepStatus>;

/** The three steps from the server's four facts (`onboardSteps`): step 2 is
 *  the Credit Account and the credit line together, done when a line is
 *  approved; step 3 has nothing to do on this view (an approved line swaps
 *  it for the Switches). */
function threeSteps(steps: OnboardSteps): Three {
  const credits: StepStatus =
    steps.line === "done"
      ? "done"
      : steps.stripe !== "done"
        ? steps.stripe === "unknown"
          ? "unknown"
          : "locked"
        : steps.account === "unknown"
          ? "unknown"
          : steps.account === "open"
            ? "open"
            : steps.line;
  return { stripe: steps.stripe, credits, payments: steps.complete ? "done" : "locked" };
}

/** The step that asks for something now: the first one not done, unless it
 *  is locked or unread (then nothing on the page is the owner's to do). */
function currentStep(three: Three): StepKey | null {
  for (const s of STEPS) {
    const status = three[s.key];
    if (status === "done") continue;
    return status === "open" || status === "review" || status === "rejected" || status === "accept" ? s.key : null;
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
}: {
  placeId: string;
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
  const three = threeSteps(steps);
  const current = currentStep(three);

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

  // Step 2's one signature: the Credit Account first when it is not signed,
  // then the request (the dialog calls send after this). Returns the
  // server's refusal, or null when the Credit Account is signed. A call with
  // no answer may have signed (MESITA-6029): the server's read decides.
  async function signAccount(): Promise<string | null> {
    if (contract.signed) return null;
    const r = await attempt(signLoyaltyCardsContract(placeId));
    if (r.ok) {
      setContract(r.data);
      return null;
    }
    if (!r.code || r.code === "internal") {
      const now = await refetch();
      if (now?.contract?.signed) return null;
    }
    return r.error;
  }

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
      three.stripe === "done"
        ? t("onboard.v5.stripeDone")
        : three.stripe === "unknown"
          ? t("onboard.stripe.unknown")
          : back === "return"
            ? t("onboard.stripeChecking")
            : account.state === "none"
              ? t("onboard.v5.stripeOpen")
              : t(stripeCopy.line, { count: stripeCopy.count ?? 0 }),
    credits:
      three.credits === "done"
        ? t("onboard.v5.creditsDone")
        : three.credits === "accept"
          ? t(canEdit ? "credit.row.toAccept" : "credit.row.toAcceptEditor", {
            amount: flow.toAccept?.usd_cents != null ? money(flow.toAccept.usd_cents, "USD") : "",
          })
        : three.credits === "review"
          ? t("onboard.v5.creditsReview")
          : three.credits === "rejected"
            ? steps.rejection
              ? t("credit.decisionReason", { reason: steps.rejection })
              : t("credit.decisionNoReason")
            : three.credits === "unknown"
              ? t("onboard.line.unknown")
              : three.credits === "locked"
                ? t("onboard.v5.creditsLocked")
                : t("onboard.v5.creditsOpen"),
    payments: t("onboard.v5.payOn"),
  };
  // The current step's one button.
  const action: Record<StepKey, ReactNode> = {
    stripe: (
      <button type="button" className={BUTTON} style={{ background: WINE }} disabled={!canEdit || opening} onClick={() => void stripe()}>
        {opening ? "Opening…" : (stripeCopy.button ?? "Connect Stripe")}
      </button>
    ),
    credits:
      three.credits === "review" ? null : three.credits === "accept" ? (
        // MESITA-6751: Mesita approved it; the owner's one recorded click makes it live.
        <button type="button" className={BUTTON} style={{ background: WINE }} disabled={!canEdit || !catalog || flow.busy !== null} onClick={flow.askAccept}>
          {flow.busy === "accept" ? "Accepting…" : "Accept"}
        </button>
      ) : (
        <button type="button" className={BUTTON} style={{ background: WINE }} disabled={!canEdit || !catalog || flow.busy !== null} onClick={flow.openDialog}>
          {three.credits === "rejected" ? "Request again" : "Open account"}
        </button>
      ),
    payments: null,
  };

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
          const status = three[key];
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
            <Step key={key} n={n} status={status} mark={mark} last={n === STEPS.length}>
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
      </ol>

      {flow.open && catalog ? (
        <CreditLineRequestDialog
          catalog={catalog}
          currency={currency}
          flow={flow}
          account={contract.signed ? undefined : { text: contract.text ?? null, sign: signAccount, onSigned: () => router.refresh() }}
        />
      ) : null}
      <AcceptCreditLineDialog
        line={flow.toAccept}
        catalog={catalog}
        open={flow.accepting}
        busy={flow.busy === "accept"}
        error={flow.acceptError}
        onConfirm={() => void flow.accept()}
        onCancel={flow.cancelAccept}
      />
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-sm")}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
