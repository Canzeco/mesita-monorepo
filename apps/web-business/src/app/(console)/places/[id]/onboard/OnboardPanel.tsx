"use client";

// Onboard (MESITA-5597, Genesis A1; Pato 2026-12-04, point 33): the three
// steps before a place sells credits, on one screen, strictly in order:
//   1 Connect Stripe            the Stripe row of Offers (payments/StripeRow)
//   2 Open the Credit Account   the Agreement row and its Sign dialog of the
//                               Payments page (payments/AgreementRow)
//   3 Request a credit line     the Credit line row and its request dialog
//                               (payments/CreditLineRow, CreditLineRequestDialog)
// The rows are the same components Offers and Credit draw, not copies.
// EVERY LOCK IS THE SERVER'S: a step's state comes from the onboarding state
// business-place-get derives (`onboardSteps`), and the server repeats each
// lock when the step is tried (MESITA-5577: no signature before Stripe takes
// payments, no request before the signature); its refusal is shown as it
// says it. A step the server could not read is "unknown": it offers nothing.
// Step 3 reads Waiting on Mesita while a request waits, and shows Mesita's
// reason after a rejection, with Request to send another. An approved line
// marks the page done.
// After a signature the page asks the server again (router.refresh) for the
// onboarding state; it never opens the next step by its own guess.
//
// THE LOOK (MESITA-5770, the design pass): one path. A progress strip on top
// shows the three steps with their state and says the one next action; the
// step that asks for something now wears an ink border; a locked step is one
// quiet line saying what opens it. Each step's state is a status box in the
// ticket catalog's colours (green done, blue to do, amber waiting on Mesita,
// red not approved, grey locked or unread). Explanations read in the owner's
// language (useT, the `onboard` catalog keys); step names, status words and
// buttons stay English, the console's rule (MESITA-5825).

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TestBand } from "@mesita/place-profile";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { CheckIcon, InfoIcon, LockIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { openStripe, StripeRow } from "../payments/StripeRow";
import { CreditLineRow, useCreditLines } from "../payments/CreditLineRow";
import { CreditLineRequestDialog } from "../payments/CreditLineRequestDialog";
import { ACTION, MARK, ROWS } from "../payments/rows";
import { AgreementDialog, AgreementRow, useAgreement } from "../payments/AgreementRow";
import { creditLineCase, headline, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { onboardSteps, type OnboardingState, type OnboardSteps, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { placeTabHref } from "@/lib/routes";
import { day } from "@/lib/format";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import type { CreditDecision } from "@/lib/credit-lines";
import { CreditDecisionNotice } from "../payments/CreditDecisionNotice";
import { useLanguage, useT } from "@/i18n/useT";

const SECTION = "flex scroll-mt-24 flex-col overflow-hidden p-0 sm:p-0";
const NOTE = "border-border border-t px-5 py-3 text-sm sm:px-6";

/** A step's state in the owner's words: the status box's word. */
const STATUS_LABEL: Record<StepStatus, string> = {
  done: "Done",
  open: "To do",
  locked: "Locked",
  unknown: "Couldn't check",
  review: "Waiting on Mesita",
  rejected: "Not approved",
};

/** The status box's colour, from the ticket catalog's five (Docs › Design §F3). */
const STATUS_COLOR: Record<StepStatus, StatusColor> = {
  done: "green",
  open: "blue",
  locked: "grey",
  unknown: "grey",
  review: "amber",
  rejected: "red",
};

/** The progress strip's bar for each state: the same five colours, solid. */
const BAR: Record<StepStatus, string> = {
  done: "bg-status-green-foreground",
  open: "bg-status-blue-foreground",
  locked: "bg-status-grey",
  unknown: "bg-status-grey-foreground",
  review: "bg-status-amber-foreground",
  rejected: "bg-status-red-foreground",
};

const STEPS = [
  { n: 1, key: "stripe", short: "Stripe", title: "Connect Stripe" },
  { n: 2, key: "account", short: "Credit Account", title: "Open the Credit Account" },
  { n: 3, key: "line", short: "Credit line", title: "Request your first credit line" },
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

/** The three steps as one path: a bar and a name per step, its state under
 *  it, and the one next action in a sentence. Each step links to its card. */
function Progress({ steps, current }: { steps: OnboardSteps; current: StepKey | null }) {
  const t = useT();
  const done = STEPS.filter((s) => steps[s.key] === "done").length;
  const at = STEPS.find((s) => s.key === current);
  const next = steps.complete
    ? t("onboard.next.done")
    : current === "line" && steps.line === "review"
      ? t("onboard.next.review")
      : current === "line" && steps.line === "rejected"
        ? t("onboard.next.rejected")
        : current
          ? t(`onboard.next.${current}`)
          : t("onboard.next.unknown");
  return (
    <Card className="flex flex-col gap-4">
      <div className="min-w-0 text-sm" data-onboard-progress>
        <p className="type-eyebrow text-muted-foreground">
          {steps.complete ? t("onboard.progressDone") : t("onboard.progress", { n: at?.n ?? Math.min(done + 1, 3) })}
        </p>
        <p className="mt-1 text-base font-semibold text-pretty">{next}</p>
      </div>
      <ol className="grid grid-cols-3 gap-2 sm:gap-3">
        {STEPS.map((s) => {
          const status = steps[s.key];
          return (
            <li key={s.key} className="min-w-0">
              <a href={`#onboard-step-${s.n}`} className="flex flex-col gap-1.5 rounded-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                <span className={cn("h-1.5 rounded-full", BAR[status])} aria-hidden />
                <span className={cn("text-xs leading-snug font-semibold break-words", s.key === current ? "text-foreground" : "text-muted-foreground")}>
                  {s.n} · {s.short}
                </span>
                <span className="text-muted-foreground text-xs leading-snug">
                  <span className="sr-only">: </span>
                  {STATUS_LABEL[status]}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

/** A step's header: its number (a tick when done, a lock when locked), its
 *  name and its status box, then one line on what it asks for and why. On a
 *  phone the status box sits under the name, never squeezing it. */
function StepHead({ n, title, line, status }: { n: number; title: string; line: string; status: StepStatus }) {
  const quiet = status === "locked" || status === "unknown";
  return (
    <header className="flex items-start gap-4 px-5 py-4 text-sm sm:px-6" data-onboard-step={n} data-onboard-status={status}>
      <span
        className={cn(
          MARK,
          "font-semibold tabular-nums",
          status === "done" && "bg-foreground text-paper",
          quiet && "text-muted-foreground",
        )}
        aria-hidden
      >
        {status === "done" ? <CheckIcon size={20} weight="bold" /> : status === "locked" ? <LockIcon size={20} weight="bold" /> : n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <h2 className={cn("font-sans text-base font-semibold", quiet && "text-muted-foreground")}>
            <span className="sr-only">Step {n}: </span>
            {title}
          </h2>
          <StatusBox label={STATUS_LABEL[status]} color={STATUS_COLOR[status]} />
        </div>
        <p className="text-muted-foreground text-pretty">{line}</p>
      </div>
    </header>
  );
}

export function OnboardPanel({
  placeId,
  onboarding,
  initial,
  back,
  decision = null,
}: {
  placeId: string;
  /** The server's onboarding state; fresh after each router.refresh(). */
  onboarding: OnboardingState;
  initial: PlacePayments;
  back: "return" | "refresh" | null;
  /** MESITA-5737: Mesita's unread decision on a request, shown on top. */
  decision?: CreditDecision | null;
}) {
  const t = useT();
  const { language } = useLanguage();
  const router = useRouter();
  const currency = initial.currency ?? "MXN";
  const { account, can_edit: canEdit, test_mode: testMode } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(back === "refresh" ? t("onboard.stripeExpired") : null);
  // One owner for the server snapshot, as on the Credit page (MESITA-5432).
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setCreditLimit(r.data.credit_limit ?? null);
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    if (r.data.contract) setContract(r.data.contract);
    return r.data;
  }

  const steps = onboardSteps(onboarding, lines);
  const stripeReady = onboarding.stripe_ready === true;
  const signed = onboarding.credit_account_signed === true;
  const current = currentStep(steps);

  async function stripe() {
    setOpening(true);
    setError(null);
    const r = await openStripe(placeId, account, "onboard");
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
  const room = creditLimit?.limit_cents != null && live ? headline(creditLimit.limit_cents, creditLimit.outstanding_cents) : null;
  const flow = useCreditLines({ placeId, lines, catalog, refetch, onPageError: setError });
  // The row's case reads the server's two steps, never this page's Stripe or
  // signature snapshot; the catalog's `blocked_by` is the server's too.
  const rowCase = creditLineCase({
    limit: creditLimit,
    lines,
    catalog,
    currency,
    takesCards: stripeReady,
    agreementSigned: signed,
    now: flow.openedAt,
    formatDay: day,
    t,
  });

  const stripeLine = steps.stripe === "done" ? t("onboard.stripe.done") : steps.stripe === "unknown" ? t("onboard.stripe.unknown") : t("onboard.stripe.open");
  const accountLine =
    steps.account === "done" || steps.account === "locked" || steps.account === "unknown"
      ? t(`onboard.account.${steps.account}`)
      : t("onboard.account.open");
  const lineLine =
    steps.line === "locked"
      ? t(stripeReady ? "onboard.line.locked" : "onboard.line.lockedBoth")
      : t(`onboard.line.${steps.line}`);

  /** A step's card: an ink border while it is the one asking for something. */
  const section = (key: StepKey) => cn(SECTION, key === current && "border-foreground");

  return (
    <>
      {decision ? <CreditDecisionNotice placeId={placeId} decision={decision} /> : null}
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}
      {!canEdit ? (
        <p className="bg-muted text-muted-foreground flex items-start gap-2 rounded-2xl px-5 py-3 text-sm sm:px-6" data-onboard-owner-only>
          <InfoIcon size={18} weight="bold" className="mt-px shrink-0" aria-hidden />
          <span>{t("onboard.ownerOnly")}</span>
        </p>
      ) : null}

      <Progress steps={steps} current={current} />

      {steps.complete ? (
        <Card className="flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 text-sm" data-onboard-complete>
            <p className="text-base font-semibold">{t("onboard.completeTitle")}</p>
            <p className="text-muted-foreground">{t("onboard.next.done")}</p>
          </div>
          <Link href={placeTabHref(placeId, "payments")} className={ACTION}>
            Open Payments
          </Link>
        </Card>
      ) : null}

      <Card className={section("stripe")}>
        <div id="onboard-step-1" className="scroll-mt-24">
          <StepHead n={1} title={STEPS[0].title} status={steps.stripe} line={stripeLine} />
        </div>
        <div id="stripe-account" className="border-border scroll-mt-24 border-t">
          {/* The step's heading is StepHead's; the row is a plain row (MESITA-5661). */}
          <StripeRow heading={false} account={account} opening={opening} disabled={!canEdit || opening} onOpen={() => void stripe()} />
        </div>
        {back === "return" && steps.stripe !== "done" && !error ? (
          <p className={cn(NOTE, "text-muted-foreground")} data-onboard-stripe-checking>
            {t("onboard.stripeChecking")}
          </p>
        ) : null}
      </Card>

      <Card className={section("account")}>
        <div id="onboard-step-2" className="scroll-mt-24">
          <StepHead n={2} title={STEPS[1].title} status={steps.account} line={accountLine} />
        </div>
        {steps.account === "locked" || steps.account === "unknown" ? null : (
          <ul className={ROWS}>
            <AgreementRow contract={contract} canEdit={canEdit} next flow={agreement} />
          </ul>
        )}
      </Card>

      <Card className={section("line")}>
        <div id="onboard-step-3" className="scroll-mt-24">
          <StepHead n={3} title={STEPS[2].title} status={steps.line} line={lineLine} />
        </div>
        {steps.line === "locked" || steps.line === "unknown" ? null : (
          <ul className={ROWS}>
            <CreditLineRow rowCase={rowCase} lines={lines} limit={creditLimit} room={room} currency={currency} flow={flow} mark={false} />
          </ul>
        )}
        {steps.line === "rejected" ? (
          <p className={cn(NOTE, "bg-status-red/40 text-foreground")} data-onboard-rejection>
            {steps.rejection ? t("credit.decisionReason", { reason: steps.rejection }) : t("credit.decisionNoReason")}
          </p>
        ) : null}
      </Card>

      <AgreementDialog contract={contract} currency={currency} flow={agreement} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} flow={flow} /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-[calc(var(--bar-h,0px)_+_1rem)] z-40 text-sm")}>
          {error}
        </p>
      ) : null}
    </>
  );
}
