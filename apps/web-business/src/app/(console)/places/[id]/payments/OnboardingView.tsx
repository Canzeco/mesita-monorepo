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
//   3 Turn on payments            no button here: once Mesita approves a line
//                                 (step 2 then offers Accept) and the owner
//                                 accepts it, the place is onboarded and
//                                 Payments draws the Switches (./page). The locked Switches
//                                 preview is gone from setup.
// EVERY LOCK IS THE SERVER'S: a step's state comes from the onboarding state
// business-place-get derives (`onboardSteps`), and the server repeats each
// lock when the step is tried (MESITA-5577); its refusal is shown as it says
// it. A step the server could not read is "unknown": it offers nothing.
// After a signature the page asks the server again (router.refresh); it never
// opens the next step by its own guess.
// THE SWITCH: Mesita's approval, made in Admin, then the owner's Accept.
// While a request waits, the page reads the lines again when the owner comes
// back to the tab and once a minute while it is in view; when a line is live
// it calls router.refresh(), and Payments (./page) draws the management view in
// place of this one, with no reload.
// A FOURTH STEP (MESITA-7125), only while the Credit Account's text asks for a
// guarantor (none does today): "Your guarantor signs", between the Credits
// account and payments. It opens when the owner has signed, beside Mesita's
// review, because Mesita cannot approve a line before both have signed.
// ONE CARD OF THREE ROWS (MESITA-6781, Pato's canvas; a timeline since
// MESITA-6730): each step is its circle, its title and one line; the step
// asking for something now is tinted and carries the one button; a done step
// wears a dark tick and says Done.
// Explanations read in the owner's language (the `onboard` catalog keys);
// product names, status words and buttons stay English (MESITA-5825).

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
import { useCreditLines } from "./CreditLineRow";
import { CreditLineRequestDialog } from "./CreditLineRequestDialog";
import { AcceptCreditLineDialog } from "./AcceptCreditLineDialog";
import { money, type CreditLineCatalog, type CreditLineView } from "@/lib/credit-lines";
import type { Guarantor } from "@/lib/guarantor";
import { onboardSteps, type OnboardingState, type OnboardSteps, type StepStatus } from "@/lib/onboarding";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { getPlacePayments, signLoyaltyCardsContract, type LoyaltyCardsContract, type PlacePayments } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { useLanguage, useT } from "@/i18n/useT";

/** The board's wine (#940543), the one colour on the page. */
const BUTTON = cn(
  "inline-flex h-12 shrink-0 items-center rounded-full px-6 text-base font-semibold bg-wine text-white transition hover:opacity-90 disabled:opacity-50",
  FOCUS_RING_CLASS,
);
const CIRCLE = "flex size-10 shrink-0 items-center justify-center rounded-full font-bold tabular-nums";

const STEPS = [
  { key: "stripe", title: "Create Stripe account" },
  { key: "credits", title: "Open your Credits account" },
  { key: "guarantor", title: "Your guarantor signs" },
  { key: "payments", title: "Turn on payments" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];
type Three = Record<StepKey, StepStatus>;

const GUARANTOR_STATUS: Record<Guarantor["state"], StepStatus> = { needs_contract: "locked", none: "open", invited: "review", signed: "done" };

/** The three steps from the server's four facts (`onboardSteps`): step 2 is
 *  the Credit Account and the credit line together, done when a line is
 *  approved; step 3 has nothing to do on this view (an approved line swaps
 *  it for the Switches). */
function threeSteps(steps: OnboardSteps, guarantor: Guarantor | null): Three {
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
  return { stripe: steps.stripe, credits, guarantor: guarantor ? GUARANTOR_STATUS[guarantor.state] : "done", payments: steps.complete ? "done" : "locked" };
}

/** The step that asks for something now: the first one not done, unless it
 *  is locked or unread (then nothing on the page is the owner's to do). */
function currentStep(three: Three): StepKey | null {
  // While Mesita reviews, or before an Accept the server would refuse, the
  // guarantor's signature is what is left to do.
  if ((three.credits === "review" || three.credits === "accept") && (three.guarantor === "open" || three.guarantor === "review")) return "guarantor";
  for (const s of STEPS) {
    const status = three[s.key];
    if (status === "done") continue;
    return status === "open" || status === "review" || status === "rejected" || status === "accept" ? s.key : null;
  }
  return null;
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
  const [guarantor, setGuarantor] = useState<Guarantor | null>(initial.guarantor);

  async function refetch(): Promise<PlacePayments | null> {
    const r = await attempt(getPlacePayments(placeId, language));
    if (!r.ok) return null;
    setLines(r.data.credit_lines ?? []);
    setCatalog(r.data.credit_line_catalog);
    if (r.data.contract) setContract(r.data.contract);
    setGuarantor(r.data.guarantor);
    return r.data;
  }

  const steps = onboardSteps(onboarding, lines);
  const three = threeSteps(steps, guarantor);
  const shown = STEPS.filter((s) => s.key !== "guarantor" || guarantor !== null);
  const current = currentStep(three);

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

  // Step 2's one signature: the Credit Account first when it is not signed,
  // then the request (the dialog calls send after this). Returns the
  // server's refusal, or null when the Credit Account is signed. A call with
  // no answer may have signed (MESITA-6029): the server's read decides.
  async function signAccount(): Promise<string | null> {
    if (contract.signed) return null;
    const r = await attempt(signLoyaltyCardsContract(placeId));
    if (r.ok) {
      setContract(r.data);
      // The guarantor's step opens with this signature.
      if (guarantor) void refetch();
      return null;
    }
    if (!r.code || r.code === "internal") {
      const now = await refetch();
      if (now?.contract?.signed) return null;
    }
    return r.error;
  }

  const live = lines.some((l) => l.state === "live");
  const waiting = lines.some((l) => l.state === "pending") || guarantor?.state === "invited";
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
  const link = useGuarantorLink({ placeId, guarantor, onMade: setGuarantor, onError: setError });
  const flow = useCreditLines({ placeId, lines, catalog, refetch, onPageError: setError });

  // MESITA-7108: a line is already with Mesita, or approved, and the Credit
  // Account waits for this owner's signature (a handover, a new version):
  // step 2 is the signature alone, never a second request.
  const signFirst = !contract.signed && lines.some((l) => l.state === "pending" || l.state === "to_accept");
  const agreement = useAgreement({
    placeId,
    onError: setError,
    onSigned: (signed) => {
      setContract(signed);
      if (guarantor) void refetch();
      router.refresh();
    },
    onUnknown: () => {
      void refetch().then(() => router.refresh());
    },
  });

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
                : signFirst
                  ? t(contract.new_owner ? "credit.agreementNewOwner" : "credit.agreementNewVersion")
                  : t("onboard.v5.creditsOpen"),
    guarantor: guarantor ? guarantorSays(guarantor, t, language) : "",
    payments: t("onboard.v5.payOn"),
  };
  // The current step's one button.
  const action: Record<StepKey, ReactNode> = {
    stripe: (
      <span className="flex flex-wrap items-center gap-3">
        {stripeCopy.second ? (
          <button type="button" className={cn(BUTTON, QUIET)} disabled={!canEdit || opening} onClick={() => stripeCopy.second && void stripe(stripeCopy.second.act)}>
            {stripeCopy.second.label}
          </button>
        ) : null}
        <button type="button" className={BUTTON} disabled={!canEdit || opening} onClick={() => void stripe(stripeCopy.act)}>
          {opening ? "Opening…" : (stripeCopy.button ?? "Connect Stripe")}
        </button>
      </span>
    ),
    credits:
      three.credits === "review" ? null : three.credits === "accept" ? (
        // MESITA-6751: Mesita approved it; the owner's one recorded click makes it live.
        <button type="button" className={BUTTON} disabled={!canEdit || !catalog || flow.busy !== null} onClick={flow.askAccept}>
          {flow.busy === "accept" ? "Accepting…" : "Accept"}
        </button>
      ) : signFirst ? (
        <button type="button" className={BUTTON} disabled={!canEdit || agreement.signing} onClick={agreement.open}>
          Sign
        </button>
      ) : (
        <button type="button" className={BUTTON} disabled={!canEdit || !catalog || flow.busy !== null} onClick={flow.openDialog}>
          {three.credits === "rejected" ? "Request again" : "Open account"}
        </button>
      ),
    guarantor:
      guarantor && guarantorButton(guarantor) ? (
        <button type="button" className={cn(BUTTON, guarantor.state === "invited" && QUIET)} disabled={!canEdit || link.busy} onClick={link.press}>
          {guarantorButton(guarantor)}
        </button>
      ) : null,
    payments: null,
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {testMode ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}
      {!canEdit ? (
        <p className="bg-muted text-muted-foreground flex items-start gap-2 rounded-2xl px-5 py-3 text-sm sm:px-6" data-onboard-owner-only>
          <InfoIcon size={18} weight="bold" className="mt-px shrink-0" aria-hidden />
          <span>{t("onboard.ownerOnly")}</span>
        </p>
      ) : null}

      <PlainCard title={<span data-onboard-title>{t(guarantor ? "guarantor.setupTitle" : "offers.setupTitle")}</span>}>
        <ol className="divide-hairline border-hairline divide-y border-t">
          {shown.map(({ key, title }, i) => {
            const n = i + 1;
            const status = three[key];
            const done = status === "done";
            const now = key === current;
            return (
              <li
                key={key}
                id={`onboard-step-${n}`}
                data-onboard-step={n}
                data-onboard-status={status}
                className={cn("flex scroll-mt-24 flex-wrap items-center gap-4 px-4 py-5 sm:px-6 sm:py-6", now && "bg-[#FCF5F8]")}
              >
                <span
                  aria-hidden
                  className={cn(CIRCLE, done ? "bg-foreground text-paper" : now ? "bg-wine text-white" : "text-muted-foreground border-border border-2")}
                >
                  {done ? <CheckIcon size={18} weight="bold" /> : n}
                </span>
                <div className={cn("min-w-0", now ? "flex-[1_1_220px]" : "flex-1")}>
                  <h3 className="font-sans text-[1.0625rem] font-semibold">
                    <span className="sr-only">Step {n}: </span>
                    {title}
                  </h3>
                  <p className="text-muted-foreground mt-1 text-sm leading-normal">{say[key]}</p>
                </div>
                {done ? <StatusBox label="Done" color="green" /> : now || key === "guarantor" ? action[key] : null}
              </li>
            );
          })}
        </ol>
      </PlainCard>

      {flow.open && catalog ? (
        <CreditLineRequestDialog
          catalog={catalog}
          currency={currency}
          flow={flow}
          account={contract.signed ? undefined : { text: contract.text ?? null, sign: signAccount, onSigned: () => router.refresh() }}
        />
      ) : null}
      <GuarantorDialogs flow={link} />
      <AgreementDialog contract={contract} currency={currency} owes={null} flow={agreement} />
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
