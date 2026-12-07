"use client";

import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/shared";
import { Panel, PanelHeading } from "@/components/shared/Panel";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { useT } from "@/i18n/useT";
import { signHref } from "@/lib/anonymous";
import {
  apiPartnerPayoutsList,
  apiPartnerPurchasesList,
  type PartnerStanding,
} from "@/lib/api/partners";
import {
  usePartnerStanding,
  type PartnerStandingView,
} from "@/lib/use-partner-standing";
import { useViewer } from "@/lib/identity-context";
import { href } from "@/lib/routes/href";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { ActivityPanel } from "./partners/ActivityPanel";
import { CodePanel } from "./partners/CodePanel";
import { StripePanel } from "./partners/StripePanel";
import { usePartnerRead } from "./partners/use-partner-read";

// ME › PARTNERS (Pato, 2026-12-04, Genesis I4, MESITA-5790; the whole
// program since MESITA-6280: "Everyone can be an influencer … We don't need
// a different app; all of it lives in the consumer app … it nests in Me ›
// Partners"). The old partners.mesita.ai console is gone; its host answers
// 308 here.
//
// The panels, in an order that follows the guest:
//
//   no code yet          has a code (or left)      program off
//   ┌ Deal ─────────┐    ┌ Your code ────────┐     ┌ Deal ────────┐
//   ┌ How it works ─┐    ┌ Payouts (Stripe) ─┐     │ Opening soon │
//   ┌ Your code ────┐    ┌ Activity ─────────┐     ┌ How it works ┐
//   │  [Generate]   │    ┌ Deal ─────────────┐
//   ┌ Payouts ──────┐    ┌ How it works ─────┐
//   ┌ Activity ─────┐  (only once a partner)
//
// The deal and the steps never change, so they draw at once (MESITA-6270
// D3); until consumer-partner-get answers, nothing offers Generate: the
// Deal's status spot is a pill-shaped bone, and "Couldn't check · Try
// again" when the read fails. The numbers are the program's (spec I1); the
// server applies them. While genesis_partners is off (or turns off
// mid-session) only Deal and How it works show: no code is made and nothing
// reaches Stripe (MESITA-6268).

/** "Partners" stays English in every language (the glossary). */
const TITLE = "Partners";

/** The worked example's plan: Max, a year, US$999 (the server's
 *  REFILL_PACK_CENTS, _shared/premier). A code takes 10% off, rounded half
 *  up like the server; the partner earns 30% of what the place pays. */
const EXAMPLE_LIST_CENTS = 99_900;
const exampleCents = () => {
  const pays = Math.round(EXAMPLE_LIST_CENTS * 0.9);
  return { list: EXAMPLE_LIST_CENTS, pays, earn: Math.round(pays * 0.3) };
};

/** US$999 or US$899.10: cents only when there are some. Pure. */
export function usd(cents: number): string {
  const whole = cents % 100 === 0;
  return `US$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })}`;
}

/** /me/partners: signed out goes to the sign-in and back here. */
export function PartnersPage() {
  const router = useRouter();
  const viewer = useViewer();
  const here = href("mePartners");
  useEffect(() => {
    if (viewer === "anonymous") router.replace(signHref(here));
  }, [viewer, router, here]);
  const standing = usePartnerStanding(viewer !== "anonymous");

  return (
    <MeScreen title={TITLE}>
      <PartnersBody standing={standing} />
    </MeScreen>
  );
}

/** Not on (loading, off, failed): the program explained, nothing to tap
 *  but Try again. */
function Explainer({ status }: { status: Exclude<PartnerStandingView, { kind: "on" }> }) {
  return (
    <div className="flex flex-col gap-4">
      <DealPanel status={status} />
      <HowPanel />
    </div>
  );
}

function PartnersBody({ standing }: { standing: PartnerStandingView }) {
  // The program switched off mid-session (a 404 not_available on a tap).
  const [off, setOff] = useState(false);
  if (off) return <Explainer status={{ kind: "off" }} />;
  if (standing.kind !== "on") return <Explainer status={standing} />;
  return (
    <PartnersOn
      standing={standing.standing}
      reload={standing.reload}
      onOff={() => setOff(true)}
    />
  );
}

/** The program is on: the guest's code, Stripe and activity, in the order
 *  their state calls for. */
function PartnersOn({
  standing,
  reload,
  onOff,
}: {
  standing: PartnerStanding;
  reload: () => void;
  onOff: () => void;
}) {
  const getSupabase = useLazyBrowserSupabase();
  // Bumped when a code is made: the lists are read again, so Activity shows
  // up without a reload once the guest becomes a partner.
  const [version, setVersion] = useState(0);
  const readPurchases = useCallback(
    () => apiPartnerPurchasesList(getSupabase()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` asks again
    [getSupabase, version],
  );
  const readPayouts = useCallback(
    () => apiPartnerPayoutsList(getSupabase()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` asks again
    [getSupabase, version],
  );
  const purchases = usePartnerRead(readPurchases);
  const payouts = usePartnerRead(readPayouts);

  if (purchases.state.kind === "off" || payouts.state.kind === "off") {
    return <Explainer status={{ kind: "off" }} />;
  }

  const changed = () => {
    reload();
    setVersion((v) => v + 1);
  };
  const retry = () => {
    purchases.retry();
    payouts.retry();
  };

  const panels: Record<string, ReactNode> = {
    code: <CodePanel standing={standing} onChanged={changed} onOff={onOff} />,
    stripe: standing.deactivated ? null : (
      <StripePanel
        status={standing.stripe_status}
        purchases={purchases.state.kind === "ready" ? purchases.state.data.purchases : null}
      />
    ),
    activity: <ActivityPanel purchases={purchases.state} payouts={payouts.state} retry={retry} />,
    deal: <DealPanel status={null} />,
    how: <HowPanel />,
  };
  const hasCode = standing.partner_code?.status === "active" || standing.deactivated;
  const order = hasCode
    ? ["code", "stripe", "activity", "deal", "how"]
    : ["deal", "how", "code", "stripe", "activity"];

  return (
    <div className="flex flex-col gap-4">
      {order.map((id) => (
        <Fragment key={id}>{panels[id]}</Fragment>
      ))}
    </div>
  );
}

/** The deal said once: the headline, 10% | 30% split by a hairline, never a
 *  box in a box (D5), and one worked example at Max's real list price (D1).
 *  `status` is the standing while the program is not on, for the spot above
 *  the headline; null when it is on. */
function DealPanel({ status }: { status: Exclude<PartnerStandingView, { kind: "on" }> | null }) {
  const t = useT();
  const ex = exampleCents();
  return (
    <Panel data-partners-deal>
      <div className="px-4 pt-4 pb-4">
        {status ? <StatusSpot standing={status} /> : null}
        <PanelHeading>{t("mePartners.headline")}</PanelHeading>
      </div>
      <dl className="border-border divide-border grid grid-cols-2 divide-x border-t">
        <div className="px-4 py-3">
          <dt className="text-muted-foreground text-xs">
            {t("mePartners.placeGets")}
          </dt>
          <dd
            className="text-foreground text-2xl font-bold"
            data-partners-discount
          >
            10%
          </dd>
        </div>
        <div className="px-4 py-3">
          <dt className="text-muted-foreground text-xs">
            {t("mePartners.youEarn")}
          </dt>
          <dd
            className="text-foreground text-2xl font-bold"
            data-partners-commission
          >
            30%
          </dd>
        </div>
      </dl>
      <p
        className="border-border text-muted-foreground border-t px-4 py-3 text-sm"
        data-partners-example
      >
        {t("mePartners.example", {
          price: usd(ex.list),
          pays: usd(ex.pays),
          earn: usd(ex.earn),
        })}
      </p>
    </Panel>
  );
}

/** The three steps, in the order a guest takes them (MESITA-6280). */
function HowPanel() {
  const t = useT();
  return (
    <Panel title={t("mePartners.howTitle")}>
      <ol className="flex flex-col gap-2 px-4 pt-3">
        {(["stepCode", "stepShare", "stepStripe"] as const).map((step, i) => (
          <li key={step} className="flex items-start gap-3 text-sm">
            <span
              aria-hidden
              className="bg-foreground text-paper flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
            >
              {i + 1}
            </span>
            <span className="text-foreground pt-0.5">
              {t(`mePartners.${step}`)}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-muted-foreground px-4 pt-3 pb-4 text-xs">
        {t("mePartners.fineprint")}
      </p>
    </Panel>
  );
}

/** The program's status above the headline while it is not on (D2, D3, D6):
 *  announced to screen readers; Try again is a 44px button. */
function StatusSpot({ standing }: { standing: Exclude<PartnerStandingView, { kind: "on" }> }) {
  const t = useT();
  return (
    <div role="status" className="mb-3 flex min-h-6 items-center">
      {standing.kind === "loading" ? (
        <Skeleton className="h-6 w-28 rounded-full" />
      ) : standing.kind === "error" ? (
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-muted-foreground text-sm">
            {t("mePartners.checkFailed")}
          </span>
          <button
            type="button"
            onClick={standing.reload}
            className="border-border text-foreground min-h-11 shrink-0 rounded-full border px-4 text-sm font-semibold"
          >
            {t("mePartners.retry")}
          </button>
        </div>
      ) : (
        <span
          className="bg-muted text-foreground rounded-full px-2.5 py-1 text-xs font-semibold"
          data-partners-soon
        >
          {t("mePartners.opening")}
        </span>
      )}
    </div>
  );
}

/** /me/partners's route fallback: the real page with the status bone. */
export function PartnersSkeleton() {
  return (
    <MeScreen title={TITLE}>
      <Explainer status={{ kind: "loading" }} />
      <p role="status" className="sr-only">
        Loading Partners
      </p>
    </MeScreen>
  );
}
