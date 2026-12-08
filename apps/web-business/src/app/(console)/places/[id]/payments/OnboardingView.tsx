"use client";

// Payments' first view (MESITA-6353, Pato 2026-12-08: "a short, persuasive
// sequence of steps built to get the owner through onboarding"): what a place
// that is not onboarded sees on Payments, and nothing else. It replaced the
// Onboard page (MESITA-5597), whose three steps it keeps.
//   How it works   what Buy Credits is, the three vouchers (the server's
//                  catalog: price, bonus, credit), why the bonus waits
//                  (`bonus_after_sec`), Mesita's fee (`fee_bps`, else today's
//                  fee from the request catalog) and that credits are not
//                  refundable. Every number is read, never typed here.
//   1 Connect Stripe            ./StripeRow
//   2 Open the Credit Account   ./AgreementRow and its Sign dialog
//   3 Request a credit line     ./CreditLineRow and ./CreditLineRequestDialog
// The rows are the same components the management view draws, not copies.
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
//
// THE LOOK (MESITA-5770): one path. A progress strip shows the three steps
// and says the one next action; the step that asks for something now wears
// an ink border; a locked step is one quiet line saying what opens it.
// Explanations read in the owner's language (the `onboard` catalog keys);
// product names, status words and buttons stay English (MESITA-5825).

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { TestBand } from "@mesita/place-profile";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { CheckIcon, ClockIcon, CoinsIcon, InfoIcon, LockIcon, PercentIcon, ProhibitIcon, TicketIcon } from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import { Card } from "@/components/shell/Page";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { openStripe, StripeRow } from "./StripeRow";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { MARK, ROWS } from "./rows";
import { AgreementDialog, AgreementRow, useAgreement } from "./AgreementRow";
import { bpsPct, creditLineCase, headline, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import { onboardSteps, type OnboardingState, type OnboardSteps, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { day } from "@/lib/format";
import { getPlacePayments, type CreditLimit, type LoyaltyCardsContract, type PlacePayments } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { moneyLabel } from "@mesita/place-profile/lib/money";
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

/** One point of How it works: a mark, a title and what it means. */
function Point({ mark: Mark, title, children }: { mark: Icon; title: string; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-4 px-5 py-4 text-sm sm:px-6">
      <span className={cn(MARK, "text-foreground")} aria-hidden>
        <Mark size={20} weight="bold" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <h3 className="font-sans text-base font-semibold">{title}</h3>
        <div className="text-muted-foreground text-pretty">{children}</div>
      </div>
    </li>
  );
}

/** The three vouchers (MESITA-5134), as the server's catalog prices them in
 *  the place's currency. A voucher the catalog lacks is left out. */
const VOUCHERS = [
  { key: "voucher_200", name: "Small" },
  { key: "voucher_1000", name: "Medium" },
  { key: "voucher_5000", name: "Big" },
] as const;

/** HOW IT WORKS (MESITA-6353): why a place wants this, before what it asks.
 *  Every number is the server's: the catalog lines, their bonus wait and the
 *  fee. A number the server did not send is not said. */
function HowItWorks({ initial }: { initial: PlacePayments }) {
  const t = useT();
  const currency = initial.currency ?? "MXN";
  const lines = VOUCHERS.flatMap((v) => {
    const line = initial.catalog[v.key];
    return line && line.price_cents > 0 ? [{ ...v, line, bps: Math.round((line.bonus_cents * 10000) / line.price_cents) }] : [];
  });
  const waitSec = lines.find((l) => l.line.bonus_after_sec != null)?.line.bonus_after_sec ?? null;
  const hours = waitSec != null ? Math.max(1, Math.round(waitSec / 3600)) : null;
  const feeBps = initial.fee_bps ?? initial.credit_line_catalog?.fee.fee_bps ?? null;
  return (
    <Card className={SECTION} data-onboard-how>
      <header className="px-5 py-4 sm:px-6">
        <p className="type-eyebrow text-muted-foreground">{t("onboard.how.eyebrow")}</p>
        <h2 className="mt-1 font-sans text-lg font-semibold text-pretty">{t("onboard.how.title")}</h2>
        <p className="text-muted-foreground mt-1 text-sm text-pretty">{t("onboard.how.lead")}</p>
      </header>
      <ol className="divide-border border-border divide-y border-t">
        <Point mark={CoinsIcon} title={t("onboard.how.buy.title")}>
          <p>{t("onboard.how.buy.body")}</p>
        </Point>
        {lines.length > 0 ? (
          <Point mark={TicketIcon} title={t("onboard.how.vouchers.title")}>
            <p>{t("onboard.how.vouchers.body")}</p>
            <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3" data-onboard-vouchers>
              {lines.map((l) => (
                <li key={l.key} className="border-border text-foreground flex flex-col gap-0.5 rounded-xl border px-3 py-2">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{l.name}</span>
                    <span className="text-lg font-bold tabular-nums">+{bpsPct(l.bps)}</span>
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {t("onboard.how.vouchers.line", { pays: moneyLabel(l.line.price_cents, currency), gets: moneyLabel(l.line.credit_cents, currency) })}
                  </span>
                </li>
              ))}
            </ul>
          </Point>
        ) : null}
        <Point mark={ClockIcon} title={hours != null ? t("onboard.how.wait.title", { count: hours }) : t("onboard.how.wait.titleLater")}>
          <p>{t("onboard.how.wait.body")}</p>
        </Point>
        {feeBps != null ? (
          <Point mark={PercentIcon} title={t("onboard.how.fee.title", { pct: bpsPct(feeBps) })}>
            <p>{t("onboard.how.fee.body")}</p>
          </Point>
        ) : null}
        <Point mark={ProhibitIcon} title={t("onboard.how.refund.title")}>
          <p>{t("onboard.how.refund.body")}</p>
        </Point>
      </ol>
    </Card>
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
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}
      {!canEdit ? (
        <p className="bg-muted text-muted-foreground flex items-start gap-2 rounded-2xl px-5 py-3 text-sm sm:px-6" data-onboard-owner-only>
          <InfoIcon size={18} weight="bold" className="mt-px shrink-0" aria-hidden />
          <span>{t("onboard.ownerOnly")}</span>
        </p>
      ) : null}

      <HowItWorks initial={initial} />

      <Progress steps={steps} current={current} />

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
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-sm")}>
          {error}
        </p>
      ) : null}
    </>
  );
}
