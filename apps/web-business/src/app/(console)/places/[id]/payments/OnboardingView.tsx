"use client";

// Commerce's first view (MESITA-6353): what a place that is not onboarded sees,
// and nothing else.
// THREE STEPS (MESITA-7661, Pato 2026-12-22; four since MESITA-7407), one
// card of rows:
//   1 Sign the Commerce agreement  always first: the place's contract with
//                                  Mesita, the legal frame without numbers,
//                                  where the currency is picked; one box the
//                                  owner scrolls through and signs twice
//                                  (./AgreementRow)
//   2 Connect Stripe               openStripe (./StripeRow)
//   3 Request capacity             two rows (MESITA-7752, Pato 2026-12-23), the
//                                  same ./CreditLineRow as Account's: Prepaid
//                                  capacity, required, and Future Sales capacity,
//                                  optional, only when the server sent
//                                  `special`. Each has its own Request
//                                  (./CreditLineRequestDialog), Withdraw while
//                                  Mesita reads it, and Mesita's reason after a
//                                  decline. Done once Prepaid capacity is live;
//                                  Future Sales capacity never blocks or makes it
// 2 and 3 open together once the agreement is signed, in either order. The
// limit goes live when Mesita approved it and Stripe takes payments, whichever
// is last; the server does it, with no click.
// EVERY LOCK IS THE SERVER'S: a step's state comes from the onboarding state
// (`onboardSteps`), and the server repeats each lock when the step is tried
// (MESITA-5577); its refusal is shown as it says it. A step the server could
// not read is "unknown": it offers nothing.
// While something waits on Mesita or the guarantor, the page reads again when
// the owner comes back to the tab and once a minute in view; a live limit calls
// router.refresh(), and the management view takes this one's place.
// A FOURTH STEP (MESITA-7125), only while the terms ask for a guarantor (none
// does today): "Your guarantor signs", after the agreement.
// Each step is its circle, its title and one line; a step asking for something
// now is tinted and carries the one button; a done step wears a dark tick.
// Explanations read in the owner's language (the `onboard` catalog keys);
// titles, status words and buttons stay English (MESITA-5825).

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TestBand } from "@mesita/place-profile";
import { CheckIcon, InfoIcon } from "@phosphor-icons/react/dist/ssr";
import { PlainCard } from "@/components/place-manage/SettingsRows";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { accountCopy, openStripe, type StripeAct, stripeAsks } from "./StripeRow";
import { QUIET } from "./rows";
import { GuarantorDialogs, guarantorButton, guarantorSays, useGuarantorLink } from "./Guarantor";
import { AgreementDialog, useAgreement } from "./AgreementRow";
import { CreditLineRow, useCreditLines } from "./CreditLineRow";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { creditLineCase, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import type { SpecialPayments } from "@/lib/special";
import { day } from "@/lib/format";
import type { Guarantor } from "@/lib/guarantor";
import { onboardSteps, type OnboardingState, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { getPlacePayments, type LoyaltyCardsContract, type PlacePayments } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

/** The page's one colour: `bg-wine`, the design system's ink since MESITA-7529. */
const BUTTON = cn(
  "inline-flex h-12 shrink-0 items-center rounded-full px-6 text-ds-callout font-semibold bg-wine text-ds-on-dark transition hover:opacity-90 disabled:opacity-50",
  FOCUS_RING_CLASS,
);
const CIRCLE = "flex size-10 shrink-0 items-center justify-center rounded-full font-bold tabular-nums";

const STEPS = [
  { key: "account", get title() { return word("commerce.label.signTheCommerceAgreement"); } },
  { key: "guarantor", get title() { return word("commerce.label.yourGuarantorSigns"); } },
  { key: "stripe", get title() { return word("commerce.label.connectStripe"); } },
  { key: "limits", get title() { return word("commerce.label.getYourLimits"); } },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

const GUARANTOR_STATUS: Record<Guarantor["state"], StepStatus> = { needs_contract: "locked", none: "open", invited: "review", signed: "done" };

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
  // MESITA-7752: Future Sales capacity; null while the Special gate is off.
  const [special, setSpecial] = useState<SpecialPayments | null>(initial.special);
  const specialLines = special?.lines ?? [];
  const [guarantor, setGuarantor] = useState<Guarantor | null>(initial.guarantor);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId));
    if (!r.ok) return null;
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    setSpecial(r.data.special);
    if (r.data.contract) setContract(r.data.contract);
    setGuarantor(r.data.guarantor);
    return r.data;
  }

  const steps = onboardSteps(onboarding, lines);
  const status: Record<StepKey, StepStatus> = {
    account: steps.account,
    guarantor: guarantor ? GUARANTOR_STATUS[guarantor.state] : "done",
    stripe: steps.stripe,
    limits: steps.limits,
  };
  const shown = STEPS.filter((s) => s.key !== "guarantor" || guarantor !== null);

  async function stripe(act: StripeAct) {
    const asks = stripeAsks(account, act);
    if (asks && !window.confirm(t(asks))) return;
    setOpening(true);
    setError(null);
    const r = await openStripe(placeId, act, "payments");
    if (!r.ok) {
      setOpening(false);
      return setError(r.error);
    }
    if (r.data.url) return window.location.assign(r.data.url);
    // Kept (MESITA-7108): the server's answer redraws the page.
    await refetch();
    router.refresh();
    setOpening(false);
  }

  const live = lines.some((l) => l.state === "live");
  const waiting = [...lines, ...specialLines].some((l) => l.state === "pending" || l.state === "approved") || guarantor?.state === "invited";
  // THE SWITCH (MESITA-6353): Mesita approves in Admin, so the answer comes from
  // elsewhere. While something waits, read again on focus and once a minute in
  // view; a live limit means the place is onboarded, and the server's next
  // read of the page draws the management view.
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
  const link = useGuarantorLink({ placeId, guarantor, onMade: setGuarantor, onError: setError });
  const flow = useCreditLines({ placeId, lines, catalog, refetch, onPageError: setError });
  const specialFlow = useCreditLines({ placeId, lines: specialLines, catalog: special?.catalog ?? null, refetch, onPageError: setError, special: true });
  const row = { currency, canEdit, agreementSigned: contract.signed, formatDay: day, t };
  // Until the first limit is live there is no limit to have failed to read.
  const prepaidCase = creditLineCase({ ...row, limit: initial.credit_limit ?? { limit_cents: null, outstanding_cents: 0, fee_bps: null }, lines, catalog });
  const futureCase = special
    ? creditLineCase({
        ...row,
        limit: special.capacity ? { limit_cents: special.capacity.limit_cents, outstanding_cents: special.capacity.used_cents, fee_bps: null } : null,
        lines: specialLines,
        catalog: special.catalog,
        special: true,
      })
    : null;

  const agreement = useAgreement({
    placeId,
    onError: setError,
    onSigned: (signed) => {
      setContract(signed);
      void refetch();
      router.refresh();
    },
    onUnknown: () => {
      void refetch().then(() => router.refresh());
    },
  });

  // Each step's one line, by its state.
  const stripeCopy = accountCopy(account);
  const unread = t("onboard.unread");
  const say: Record<StepKey, string> = {
    account: status.account === "done" ? t("onboard.termsDone") : status.account === "unknown" ? unread : t("onboard.termsOpen"),
    guarantor: guarantor ? guarantorSays(guarantor, t, language) : "",
    stripe:
      status.stripe === "done"
        ? t("onboard.stripeDone")
        : status.stripe === "unknown"
          ? t("onboard.stripeUnread")
          : back === "return"
            ? t("onboard.stripeChecking")
            : account.state === "none" || status.stripe === "locked"
              ? t("onboard.stripeOpen")
              : t(stripeCopy.line, { count: stripeCopy.count ?? 0 }),
    // The step's own line follows Prepaid capacity; each row says the rest.
    limits:
      status.limits === "done"
        ? t("onboard.limitsDone")
        : status.limits === "unknown"
          ? unread
          : status.limits === "review"
            ? steps.approved
              ? t("onboard.approvalDone")
              : t("onboard.approvalReview")
            : status.limits === "rejected"
              ? t("onboard.requestRejected")
              : t("onboard.requestOpen"),
  };
  // An open step's one button.
  const action: Record<StepKey, ReactNode> = {
    account: (
      <button type="button" className={BUTTON} disabled={!canEdit || agreement.signing} onClick={agreement.open}>
        {t("commerce.label.readAndSign")}
      </button>
    ),
    guarantor:
      guarantor && guarantorButton(guarantor) ? (
        <button type="button" className={cn(BUTTON, guarantor.state === "invited" && QUIET)} disabled={!canEdit || link.busy} onClick={link.press}>
          {guarantorButton(guarantor)}
        </button>
      ) : null,
    stripe: (
      <span className="flex flex-wrap items-center gap-3">
        {stripeCopy.second ? (
          <button type="button" className={cn(BUTTON, QUIET)} disabled={!canEdit || opening} onClick={() => stripeCopy.second && void stripe(stripeCopy.second.act)}>
            {stripeCopy.second.label}
          </button>
        ) : null}
        <button type="button" className={BUTTON} disabled={!canEdit || opening} onClick={() => void stripe(stripeCopy.act)}>
          {opening ? t("commerce.label.opening") : (stripeCopy.button ?? t("commerce.label.connectStripe"))}
        </button>
      </span>
    ),
    // Its buttons are the two rows' own, under the step.
    limits: null,
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}
      {!canEdit ? (
        <p className="bg-muted text-muted-foreground flex items-start gap-2 rounded-2xl px-5 py-3 text-ds-subhead sm:px-6" data-onboard-owner-only>
          <InfoIcon size={18} weight="bold" className="mt-px shrink-0" aria-hidden />
          <span>{t("onboard.ownerOnly")}</span>
        </p>
      ) : null}

      <PlainCard title={<span data-onboard-title>{t(guarantor ? "guarantor.setupTitle" : "offers.setupTitle")}</span>}>
        <ol className="divide-hairline border-hairline divide-y border-t">
          {shown.map(({ key, title }, i) => {
            const n = i + 1;
            const state = status[key];
            const done = state === "done";
            const now = state === "open" || state === "rejected" || state === "review";
            return (
              <li
                key={key}
                id={`onboard-step-${n}`}
                data-onboard-step={n}
                data-onboard-status={state}
                className={cn("flex scroll-mt-24 flex-wrap items-center gap-4 px-4 py-5 sm:px-6 sm:py-6", now && "bg-ds-tint-soft")}
              >
                <span
                  aria-hidden
                  className={cn(CIRCLE, done ? "bg-foreground text-paper" : now ? "bg-wine text-ds-on-dark" : "text-muted-foreground border-border border-2")}
                >
                  {done ? <CheckIcon size={18} weight="bold" /> : n}
                </span>
                <div className={cn("min-w-0", now ? "flex-[1_1_220px]" : "flex-1")}>
                  <h3 className="font-sans text-ds-body font-semibold">
                    <span className="sr-only">{t("commerce.label.step")}{" "}{n}: </span>
                    {title}
                  </h3>
                  <p className="text-muted-foreground mt-1 text-ds-subhead leading-normal">{say[key]}</p>
                </div>
                {done ? <StatusBox label={t("commerce.label.done")} color="green" /> : now ? action[key] : null}
                {key === "limits" && (now || done) ? (
                  <ul className="border-hairline divide-hairline bg-card basis-full divide-y rounded-xl border sm:ml-14" data-onboard-capacities>
                    <CreditLineRow rowCase={prepaidCase} flow={flow} setup />
                    {futureCase ? <CreditLineRow rowCase={futureCase} flow={specialFlow} special setup /> : null}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
      </PlainCard>

      <GuarantorDialogs flow={link} />
      <AgreementDialog contract={contract} currency={currency} currencyOpen={initial.currency_open} owes={null} flow={agreement} />
      {flow.open && catalog ? <CreditLineRequestDialog catalog={catalog} currency={currency} lines={lines} flow={flow} /> : null}
      {specialFlow.open && special?.catalog ? <CreditLineRequestDialog catalog={special.catalog} currency={currency} lines={specialLines} flow={specialFlow} special /> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40 text-ds-subhead")}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
