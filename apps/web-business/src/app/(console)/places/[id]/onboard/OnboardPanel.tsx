"use client";

// Onboard (MESITA-5597, Genesis A1; Pato 2026-12-04, point 33): the three
// steps before a place sells credits, on one screen, strictly in order:
//   1 Connect Stripe            the Stripe row of Offers (payments/StripeRow)
//   2 Open the Credit Account   the Agreement row and its Sign dialog of the
//                               Credit page (credits/AgreementRow)
//   3 Request a credit line     the Credit line row and its request dialog
//                               (payments/CreditLineRow, CreditLineRequestDialog)
// The rows are the same components Offers and Credit draw, not copies.
// EVERY LOCK IS THE SERVER'S: a step's state comes from the onboarding state
// business-place-get derives (`onboardSteps`), and the server repeats each
// lock when the step is tried (MESITA-5577: no signature before Stripe takes
// payments, no request before the signature); its refusal is shown as it
// says it. A step the server could not read is "unknown": it offers nothing.
// Step 3 reads In review while a request waits for Mesita, and shows Mesita's
// reason after a rejection, with Request to send another. An approved line
// marks the page done.
// After a signature the page asks the server again (router.refresh) for the
// onboarding state; it never opens the next step by its own guess.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TestBand } from "@mesita/place-profile";
import { CheckIcon, LockIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { openStripe, STRIPE_CHECKING, StripeRow } from "../payments/StripeRow";
import { CreditLineRow, useCreditLines } from "../payments/CreditLineRow";
import { CreditLineRequestDialog } from "../payments/CreditLineRequestDialog";
import { ACTION, MARK, ROWS, VALUE } from "../payments/rows";
import { AgreementDialog, AgreementRow, useAgreement } from "../credits/AgreementRow";
import { creditLineCase, headline, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { onboardSteps, type OnboardingState, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { placeTabHref } from "@/lib/routes";
import { day } from "@/lib/format";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import type { CreditDecision } from "@/lib/credit-lines";
import { CreditDecisionNotice } from "../credits/CreditDecisionNotice";

const SECTION = "flex flex-col overflow-hidden p-0 sm:p-0";
const NOTE = "border-border text-muted-foreground border-t px-5 py-3 text-sm sm:px-6";

/** A step's state in the owner's words. */
const STATUS_LABEL: Record<StepStatus, string> = {
  done: "Done",
  open: "To do",
  locked: "Locked",
  unknown: "Couldn't check",
  review: "In review",
  rejected: "Not approved",
};

/** A step's header: its number (a tick when done, a lock when locked), its
 *  name, one grey line and its state on the right. */
function StepHead({ n, title, line, status }: { n: number; title: string; line: string; status: StepStatus }) {
  return (
    <header className="flex items-center gap-4 px-5 py-4 text-sm sm:px-6" data-onboard-step={n} data-onboard-status={status}>
      <span className={cn(MARK, "font-semibold tabular-nums", status === "done" && "bg-foreground text-paper")} aria-hidden>
        {status === "done" ? <CheckIcon size={20} weight="bold" /> : status === "locked" ? <LockIcon size={20} weight="bold" /> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="font-sans text-base font-semibold">
          <span className="sr-only">Step {n}: </span>
          {title}
        </h2>
        <p className="text-muted-foreground">{line}</p>
      </div>
      <p className={cn(VALUE, status !== "done" && "text-muted-foreground")}>{STATUS_LABEL[status]}</p>
    </header>
  );
}

const UNKNOWN = "Couldn't check this step. Reload the page.";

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
  const router = useRouter();
  const currency = initial.currency ?? "MXN";
  const { account, can_edit: canEdit, test_mode: testMode } = initial;
  const [contract, setContract] = useState<LoyaltyCardsContract>(initial.contract ?? { signed: false, signed_at: null, terms_version: null });
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(back === "refresh" ? "The Stripe setup link expired. Open it again." : null);
  // One owner for the server snapshot, as on the Credit page (MESITA-5432).
  const [creditLimit, setCreditLimit] = useState<CreditLimit | null>(initial.credit_limit ?? null);
  const [lines, setLines] = useState<CreditLineView[]>(initial.credit_lines ?? []);
  const [catalog, setCatalog] = useState<CreditLineCatalog | null>(initial.credit_line_catalog);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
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
  });

  const accountLine =
    steps.account === "done"
      ? "Your agreement with Mesita to run credits is signed."
      : steps.account === "locked"
        ? "Locked until Stripe can take payments."
        : steps.account === "unknown"
          ? UNKNOWN
          : "Sign your agreement with Mesita to run credits, once per place.";
  const lineLine =
    steps.line === "done"
      ? "Mesita approved your credit line."
      : steps.line === "locked"
        ? stripeReady
          ? "Locked until the Credit Account is signed."
          : "Locked until Stripe can take payments and the Credit Account is signed."
        : steps.line === "unknown"
          ? UNKNOWN
          : steps.line === "review"
            ? "Mesita is reviewing your request."
            : steps.line === "rejected"
              ? "Mesita didn't approve your last request. You can send another."
              : "Pick a size: it is how much credit guests can hold here.";

  return (
    <>
      {decision ? <CreditDecisionNotice placeId={placeId} decision={decision} /> : null}
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail="Stripe sandbox: guests pay with test cards." /> : null}

      {steps.complete ? (
        <Card className="flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 text-sm" data-onboard-complete>
            <p className="text-base font-semibold">You&apos;re set up</p>
            <p className="text-muted-foreground">Your credit line is approved. Turn on the offers you want guests to buy.</p>
          </div>
          <Link href={placeTabHref(placeId, "payments")} className={ACTION}>
            Open Offers
          </Link>
        </Card>
      ) : null}

      <Card className={SECTION}>
        <StepHead
          n={1}
          title="Connect Stripe"
          status={steps.stripe}
          line={
            steps.stripe === "done"
              ? "Stripe can take payments for your place."
              : steps.stripe === "unknown"
                ? "Couldn't check Stripe. Reload the page."
                : "Your own Stripe account, where voucher sales land. Nothing else opens until it can take payments."
          }
        />
        <div id="stripe-account" className="border-border scroll-mt-24 border-t">
          {/* The step's heading is StepHead's; the row is a plain row (MESITA-5661). */}
          <StripeRow heading={false} account={account} opening={opening} disabled={!canEdit || opening} onOpen={() => void stripe()} />
        </div>
      </Card>

      <Card className={SECTION}>
        <StepHead n={2} title="Open the Credit Account" status={steps.account} line={accountLine} />
        {steps.account === "locked" || steps.account === "unknown" ? null : (
          <ul className={ROWS}>
            <AgreementRow contract={contract} canEdit={canEdit} next flow={agreement} />
          </ul>
        )}
      </Card>

      <Card className={SECTION}>
        <StepHead n={3} title="Request your first credit line" status={steps.line} line={lineLine} />
        {steps.line === "locked" || steps.line === "unknown" ? null : (
          <ul className={ROWS}>
            <CreditLineRow rowCase={rowCase} lines={lines} limit={creditLimit} room={room} currency={currency} flow={flow} mark={false} />
          </ul>
        )}
        {steps.line === "rejected" ? (
          <p className={NOTE} data-onboard-rejection>
            <span className="text-foreground font-medium">Mesita&apos;s reason: </span>
            {steps.rejection ?? "No reason was given."}
          </p>
        ) : null}
      </Card>

      <AgreementDialog contract={contract} currency={currency} flow={agreement} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} flow={flow} /> : null}
      {back === "return" && steps.stripe !== "done" && !error ? (
        <p className="text-muted-foreground text-sm">{STRIPE_CHECKING}</p>
      ) : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40")}>
          {error}
        </p>
      ) : null}
      {!canEdit ? <p className="text-muted-foreground text-sm">Only the owner can connect Stripe, sign or request credit.</p> : null}
    </>
  );
}
