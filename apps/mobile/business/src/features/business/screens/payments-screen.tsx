import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import type { StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyState, type MoneySettings } from "@/generated/shared/money-state";
import { moneyLabel } from "@/generated/shared/lib/money";
import { TEST_BAND_TEXT } from "@/generated/shared/lib/test-band";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import { placeHref, TAB_META } from "../access/menu";
import { businessKeys, useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard } from "../components/settings-card";
import { openPaymentDashboard } from "../monitor/api";
import { when } from "../monitor/model";
import { AccountRow } from "../payments/account-row";
import { CommerceEnded, TerminateCommerce } from "../payments/commerce-end";
import { CreditBox, CreditDecisionNotice } from "../payments/credit-box";
import { guarantorSays } from "../payments/guarantor";
import { GuarantorBox } from "../payments/guarantor-box";
import { PAYMENT_NAMES, SwitchesList, type SwitchRow } from "../payments/switches-list";
import { currentStep, onboardSteps, placeOnboarded, threeSteps, type OnboardingState } from "../payments/onboarding";
import { SetupSteps } from "../payments/onboarding-view";
import { confirmAccount, getPayments, receiveCash, setPayment, startOnboarding, type CashDue, type OffersPackage, type PaymentAccount, type PlacePayments, type StripeStage } from "../payments/api";
import { afterReceive, attempt, CARDS_KEY, OFFER_KEYS, PACKAGE_SEED, pausedWhy, payBillSwitch, saveSwitch, stripeTakesCards, type OfferKey, type SwitchKey } from "../payments/rules";

// PAYMENTS (MESITA-6782, web-business payments/PaymentsPanel): one column,
// the web's order: the test band, Mesita's unread credit decision, Switches
// (Bill · Voucher - Small · Voucher - Big · Bid with its flag, MESITA-6713),
// any cash waiting for Received, then Accounts (Stripe account · Credit
// Account · Credit line and its lines · Mesita fee with its flag). A switch
// saves at once, one key a call; the decisions are ../payments/rules
// (saveSwitch, afterReceive) and ../payments/credit. No numbers here: those
// live under Activity.
// TWO VIEWS (web payments/page, MESITA-6353): a place whose first credit
// line was never approved sees the three setup steps instead; one-way, and
// an unread step counts as onboarded.

const BASE: Record<string, number> = { MXN: 200, USD: 10, CAD: 10 };
const OFFER_ROWS: { key: OfferKey; name: string; field: keyof OffersPackage; times: number }[] = [
  { key: "voucher_200", name: PAYMENT_NAMES.small, field: "small_bonus_bps", times: 1 },
  { key: "voucher_5000", name: PAYMENT_NAMES.big, field: "big_bonus_bps", times: 10 },
];
const STAGE: Record<StripeStage, { label: string; tone: StatusTone }> = {
  none: { label: "Not connected", tone: "grey" },
  onboarding: { label: "Onboarding", tone: "amber" },
  in_review: { label: "In review", tone: "amber" },
  connected: { label: "Connected", tone: "green" },
  action_needed: { label: "Action needed", tone: "amber" },
  payouts_paused: { label: "Payouts paused", tone: "amber" },
  confirm: { label: "New owner", tone: "amber" },
  restricted: { label: "Restricted", tone: "red" },
};
const pct = (bps: number) => `${bps / 100}%`;

/** What a Stripe button does (web StripeRow's StripeAct, MESITA-7108). */
type StripeAct = "open" | "setup" | "replace" | "keep";

/** The Stripe row's line (a catalog key) and its buttons, as on web. */
function accountCopy(a: PaymentAccount): { line: string; count?: number; button: string; act: StripeAct; second?: { label: string; act: StripeAct } } {
  const unfinished = !!a.pending;
  const change = { label: unfinished ? "Continue new setup" : "Change account", act: "replace" as const };
  switch (a.state) {
    case "confirm":
      return { line: unfinished ? "offers.stripePending" : a.details_submitted ? "offers.stripeNewOwner" : "offers.stripeNewOwnerOnly", button: unfinished ? "Continue setup" : "Connect my Stripe", act: "replace", second: a.details_submitted ? { label: "Keep this account", act: "keep" } : undefined };
    case "none":
      return { line: a.other_mode ? "offers.stripeOtherMode" : "offers.stripeNone", button: "Connect Stripe", act: "setup" };
    case "restricted":
      return { line: a.requirements_due > 0 ? "offers.stripeNeeds" : "offers.stripeReviewing", count: a.requirements_due, button: "Finish setup", act: "setup", second: change };
    case "ready":
      return { line: unfinished ? "offers.stripePendingReady" : a.payouts_enabled ? "offers.stripePayoutsOn" : "offers.stripePayoutsPending", button: "Open Stripe", act: "open", second: change };
    default:
      return { line: "offers.stripeOnboarding", button: "Continue setup", act: "setup" };
  }
}

function countryName(code: string, lng: string): string {
  try {
    return new Intl.DisplayNames([lng], { type: "region" }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export function PaymentsScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const flags = useBusinessIdentity().data?.flags;
  const languageOn = flags?.business_language === true;
  const bidsOn = flags?.bids === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const key = ["business", "payments", guestId, placeId, lng];
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => getPayments(placeId, lng, signal) });
  const said = useErrorCopy(read.error);
  const frame = useFramePlace(placeId).data;
  const decision = frame?.creditDecision ?? null;
  const onboarding = frame?.onboarding ?? null;
  const meta = TAB_META.payments;
  // The paused line's step links (web `#credit-lines` / `#stripe-account`)
  // scroll this page to a box; Panel measures where each box sits.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollTo = (y: number) => scroller.current?.scrollTo({ y: Math.max(0, y - space.lg), animated: true });
  return (
    <ScrollView ref={scroller} style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={read.isRefetching} onRefresh={() => void read.refetch()} />}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} />
      {decision ? <CreditDecisionNotice key={decision.lineId} placeId={placeId} decision={decision} t={t} /> : null}
      {read.isPending ? (
        <>
          <Skeleton style={styles.boneTop} />
          <Skeleton style={styles.bone} />
          <Skeleton style={styles.boneTop} />
        </>
      ) : !read.data ? (
        <ErrorState title={t("offers.loadError")} message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void read.refetch()} />
      ) : read.data.commerce && read.data.commerce.status !== "open" ? (
        <CommerceEnded placeId={placeId} account={read.data.commerce} timezone={read.data.timezone} onPaid={read.refetch} t={t} lng={lng} />
      ) : (
        <Panel placeId={placeId} data={read.data} onboarding={onboarding} queryKey={key} refetch={async () => {
          const r = await read.refetch();
          return r.isError ? null : (r.data ?? null);
        }} t={t} lng={lng} bidsOn={bidsOn} scrollTo={scrollTo} />
      )}
      {read.data?.commerce?.can_terminate ? <TerminateCommerce placeId={placeId} onEnded={read.refetch} t={t} /> : null}
    </ScrollView>
  );
}

function Panel({
  placeId,
  data,
  onboarding,
  queryKey,
  refetch,
  t,
  lng,
  bidsOn,
  scrollTo,
}: {
  placeId: string;
  data: PlacePayments;
  /** The frame's onboarding read; null until it lands (the management view). */
  onboarding: OnboardingState | null;
  queryKey: unknown[];
  refetch: () => Promise<PlacePayments | null>;
  t: BusinessT;
  lng: string;
  /** The `bids` flag (MESITA-6544). */
  bidsOn: boolean;
  /** Scrolls the page to a y inside its content (the step links). */
  scrollTo: (y: number) => void;
}) {
  const router = useRouter();
  const client = useQueryClient();
  const [bidsBusy, setBidsBusy] = useState(false);
  const [busy, setBusy] = useState<SwitchKey | "stripe" | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const { settings, account, canEdit, currency } = data;
  const pending = !canEdit || busy !== null;
  const patch = (fn: (d: PlacePayments) => PlacePayments) => client.setQueryData<PlacePayments>(queryKey, (d) => (d ? fn(d) : d));

  const takesCards = stripeTakesCards(data);
  const modulesOn = takesCards && data.signed;
  const anyVoucherOn = OFFER_KEYS.some((k) => settings[k]);
  const saleRule = moneyState(settings as MoneySettings, { charges_enabled: account.charges_enabled }, null).vouchers_on_sale;
  const why = anyVoucherOn ? pausedWhy(data, saleRule) : null;
  const live = data.lineStates.includes("live");
  const pendingLine = data.lineStates.includes("pending");
  const waiting = pendingLine || data.guarantor?.state === "invited";
  const limit = data.creditLimit;
  const payBill = payBillSwitch(settings);
  // Mesita Payments (MESITA-6656, web PaymentsPanel's twin): as stored; On needs Stripe.
  const cardsOn = settings[CARDS_KEY] === true;
  const pkg = data.package ?? PACKAGE_SEED;
  // Where the Accounts card sits in the page and its credit rows in the card, for the step links.
  const spots = useRef({ stripe: 0, credit: 0 });
  /** The paused line's next step (web PaymentsPanel `step`): the page scrolls to its row. */
  const step = (text: string, to: "stripe" | "credit") => (
    <Text
      role="small"
      tone="statusAmberInk"
      style={styles.underline}
      accessibilityRole="link"
      onPress={() => {
        scrollTo(spots.current.stripe + (to === "credit" ? spots.current.credit : 0));
      }}
    >
      {text}
    </Text>
  );

  async function setOffer(k: SwitchKey, enabled: boolean) {
    setBusy(k);
    setError(null);
    try {
      const out = await saveSwitch(k, enabled, () => attempt(setPayment(placeId, k, enabled)), refetch);
      if (!out.ok) return setError(out.error);
      if (out.settings) {
        const next = out.settings;
        patch((d) => ({ ...d, settings: next }));
        void refetch();
      }
    } finally {
      setBusy(null);
    }
  }

  /** Take bids: one key a call; Off is reversible, so no confirm. */
  async function setBids(enabled: boolean) {
    setBidsBusy(true);
    setError(null);
    try {
      const next = await setPayment(placeId, "bids", enabled);
      patch((d) => ({ ...d, settings: next }));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("offers.loadError"));
      void refetch();
    } finally {
      setBidsBusy(false);
    }
  }

  function askOff(k: SwitchKey) {
    const name = k === CARDS_KEY ? PAYMENT_NAMES.bill : (OFFER_ROWS.find((r) => r.key === k)?.name ?? "this offer");
    const body = k === CARDS_KEY ? t("offers.turnOffPayCards") : t("offers.turnOffVoucher");
    Alert.alert(t("offers.turnOffTitle", { name }), body, [
      { text: "Cancel", style: "cancel" },
      { text: "Turn off", style: "destructive", onPress: () => void setOffer(k, false) },
    ]);
  }

  /** A Stripe button: keeping or changing the account asks first (web stripeAsks). */
  function stripe(act: StripeAct) {
    const asks = act === "keep" ? "offers.stripeKeepConfirm" : act === "replace" && account.state !== "confirm" && !account.pending ? "offers.stripeChangeConfirm" : null;
    if (!asks) return void runStripe(act);
    Alert.alert(act === "keep" ? "Keep this account" : "Change account", t(asks), [
      { text: "Cancel", style: "cancel" },
      { text: act === "keep" ? "Keep" : "Continue", onPress: () => void runStripe(act) },
    ]);
  }

  async function runStripe(act: StripeAct) {
    setBusy("stripe");
    setError(null);
    setChecking(false);
    try {
      if (act === "keep") {
        const r = await attempt(confirmAccount(placeId));
        if (!r.ok) return setError(r.error);
        void client.invalidateQueries({ queryKey: businessKeys.place(guestId, placeId) });
        await refetch();
        return;
      }
      if (act === "open") {
        const r = await attempt(openPaymentDashboard(placeId));
        if (!r.ok) return setError(r.error);
        await WebBrowser.openBrowserAsync(r.data);
        void refetch();
        return;
      }
      const path = `/business/place/${placeId}/payments`;
      const r = await attempt(startOnboarding(placeId, webReturnUrl(path), act === "replace"));
      if (!r.ok) return setError(r.error);
      const end = await openCheckout(r.data, path);
      const now = await refetch();
      // Web: OnboardingView says onboard.stripeExpired, PaymentsPanel offers.stripeExpired.
      if (end.kind === "returned" && end.params.stripe === "refresh") setError(t(onboarding !== null && !placeOnboarded(onboarding) ? "onboard.stripeExpired" : "offers.stripeExpired"));
      else if (end.kind === "returned" && now && now.account.state !== "ready") setChecking(true);
    } finally {
      setBusy(null);
    }
  }

  function receive(row: CashDue) {
    const amount = row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : t("offers.inCredits", { amount: moneyLabel(row.credit_cents ?? 0, currency) });
    Alert.alert(t("offers.markReceived", { amount }), undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Received",
        onPress: () => {
          setReceiving(row.attempt_id);
          setError(null);
          void attempt(receiveCash(placeId, row.attempt_id, row.cash_cents)).then((r) => {
            setReceiving(null);
            const next = afterReceive(r.ok ? { ok: true } : r);
            if (next.drop) patch((d) => ({ ...d, cashDue: d.cashDue.filter((x) => x.attempt_id !== row.attempt_id) }));
            if (next.refetch) void refetch();
            if (next.error) setError(next.error === "amount_changed" ? t("offers.amountChanged") : next.error);
          });
        },
      },
    ]);
  }

  const { guestId } = useSession();
  const onboardingView = onboarding !== null && !placeOnboarded(onboarding);
  // THE SWITCH (web OnboardingView): Mesita approves in Admin, so while a
  // request waits the page reads again once a minute; a live line reads the
  // frame again, whose onboarding state then draws the management view.
  useEffect(() => {
    if (!onboardingView || !waiting) return;
    const timer = setInterval(() => void refetch(), 60_000);
    return () => clearInterval(timer);
  }, [onboardingView, waiting, refetch]);
  useEffect(() => {
    if (onboardingView && live) void client.invalidateQueries({ queryKey: businessKeys.place(guestId, placeId) });
  }, [onboardingView, live, client, guestId, placeId]);

  const copy = accountCopy(account);
  const ready = account.state === "ready";
  const stage: StripeStage = account.stage ?? (ready ? "connected" : account.state === "none" ? "none" : "onboarding");
  const stripeLine = t(copy.line, { count: copy.count });

  const testBand = data.testMode ? (
        <View style={styles.testBand} accessibilityRole="alert">
          <Text role="label" tone="testBannerInk">
            {TEST_BAND_TEXT}
          </Text>
          <Text role="small" tone="testBannerInk">
            {t("offers.testBand")}
          </Text>
        </View>
      ) : null;
  const second = copy.second;
  const stripeButton = (
    <>
      {second ? <Pill label={second.label} disabled={pending} onPress={() => stripe(second.act)} /> : null}
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: busy === "stripe", disabled: pending }}
      disabled={pending}
      onPress={() => stripe(copy.act)}
      style={({ pressed }) => [styles.stripe, (pressed || pending) && styles.dim]}
    >
      <Text role="label" tone="onBusiness">
        {busy === "stripe" ? "Opening…" : copy.button}
      </Text>
      {ready && busy !== "stripe" ? <Icon name="external-link" size={16} color={colors.onBusiness} /> : null}
    </Pressable>
    </>
  );
  const errorBox = <ErrorLine text={error} />;
  const creditInput = { placeId, canEdit, currency, takesCards, contract: data.contract, limit: data.creditLimit, lines: data.lines, catalog: data.creditCatalog };

  // THE SWITCHES (MESITA-6726, the web's MESITA-6713 board V5): Bill,
  // Voucher - Small, Voucher - Big, Bid; each its explanation, Mesita's fee
  // and its switch.
  const rates = data.feeRates;
  const bidsOnNow = settings.bids !== false;
  const voucherRows: SwitchRow[] = OFFER_ROWS.flatMap((r) => {
    const cat = data.catalog[r.key];
    const fallback = BASE[currency] ? BASE[currency] * 100 * r.times : null;
    const price = cat?.price_cents ?? fallback;
    if (price === null) return [];
    const bps = cat && cat.price_cents > 0 ? Math.round((cat.bonus_cents * 10000) / cat.price_cents) : pkg[r.field];
    const credit = cat?.credit_cents ?? price + Math.floor((price * bps) / 10000);
    const isOn = settings[r.key] === true;
    return [
      {
        key: r.key,
        kind: "voucher" as const,
        name: r.name,
        bonus: `+${pct(bps)}`,
        // MESITA-6768: Mesita's share is taken at the charge; the server's split.
        explanation:
          cat?.fee_cents != null && cat.place_cents != null && (rates?.voucher_bps ?? data.feeBps) != null
            ? t("offers.explainVoucherNet", {
                pays: moneyLabel(price, currency),
                net: moneyLabel(cat.place_cents, currency),
                pct: pct((rates?.voucher_bps ?? data.feeBps) as number),
                fee: moneyLabel(cat.fee_cents, currency),
                gets: moneyLabel(credit, currency),
              })
            : t("offers.explainVoucher", { pays: moneyLabel(price, currency), gets: moneyLabel(credit, currency) }),
        feeBps: rates?.voucher_bps ?? data.feeBps ?? null,
        on: isOn,
        // Off is always allowed; On needs both modules.
        locked: pending || (!isOn && !modulesOn),
        saving: busy === r.key,
        onToggle: () => (isOn ? askOff(r.key) : void setOffer(r.key, true)),
      },
    ];
  });
  const rows: SwitchRow[] = [
    {
      key: CARDS_KEY,
      kind: "bill",
      name: PAYMENT_NAMES.bill,
      explanation: t("offers.explainBill"),
      feeBps: rates?.bill_bps ?? null,
      on: cardsOn,
      locked: pending || (!cardsOn && (!takesCards || payBill.byMesita)),
      saving: busy === CARDS_KEY,
      onToggle: () => (cardsOn ? askOff(CARDS_KEY) : void setOffer(CARDS_KEY, true)),
    },
    ...voucherRows,
    ...(bidsOn
      ? [
          {
            key: "bids",
            kind: "bid" as const,
            name: PAYMENT_NAMES.bid,
            explanation: t("offers.explainBid"),
            feeBps: rates?.bid_bps ?? null,
            on: bidsOnNow,
            locked: !canEdit || bidsBusy,
            saving: bidsBusy,
            // Off needs no confirm: it stops new bids only (MESITA-6544).
            onToggle: () => void setBids(!bidsOnNow),
          },
        ]
      : []),
  ];

  // Why a switch can't turn on, in step order; then why vouchers that are On don't sell.
  const notes: React.ReactNode[] = [];
  // MESITA-7108: after a handover one line says what pauses and who resumes it.
  const handover = account.state === "confirm" ? "stripe" : takesCards && data.contract.new_owner ? "sign" : null;
  if (handover) notes.push(handover === "stripe" ? step(t("offers.newOwnerStripe"), "stripe") : step(t("offers.newOwnerSign"), "credit"));
  else if (!takesCards) notes.push(step(t("offers.needStripe"), "stripe"));
  else if (!data.signed) notes.push(step(t("offers.needAgreement"), "credit"));
  if (payBill.byMesita) notes.push(t("offers.payBillByMesita"));
  if (why && !handover) {
    notes.push(
      why === "no_line" ? (
        <>
          {t("offers.pausedNoLine")} {pendingLine ? `${t("offers.creditWaiting")}.` : <>{step(t("offers.pausedNoLineLink"), "credit")}.</>}
        </>
      ) : why === "limit" && limit ? (
        <>
          {t("offers.pausedLimit", { amount: moneyLabel(limit.outstanding_cents, limit.currency) })} {step(t("offers.pausedLimitLink"), "credit")}.
        </>
      ) : why === "guarantor" ? (
        step(t("guarantor.paused"), "credit")
      ) : why === "paused" ? (
        t("offers.pausedMesita")
      ) : (
        <>
          {t("offers.pausedStripe")} {step(t("offers.pausedStripeLink"), "stripe")}
        </>
      ),
    );
  }

  if (onboardingView && onboarding) {
    const steps = onboardSteps(onboarding, data.lines);
    const three = threeSteps(steps, data.guarantor);
    const current = currentStep(three);
    const toAccept = data.lines.find((l) => l.state === "to_accept") ?? null;
    // A signature or a request moves the frame's onboarding state too.
    const reread = async () => {
      void client.invalidateQueries({ queryKey: businessKeys.place(guestId, placeId) });
      return (await refetch()) !== null;
    };
    const say = {
      stripe:
        three.stripe === "done"
          ? t("onboard.v5.stripeDone")
          : three.stripe === "unknown"
            ? t("onboard.stripe.unknown")
            : checking
              ? t("onboard.stripeChecking")
              : account.state === "none"
                ? t("onboard.v5.stripeOpen")
                : stripeLine,
      credits:
        three.credits === "done"
          ? t("onboard.v5.creditsDone")
          : three.credits === "accept"
            ? t(canEdit ? "credit.row.toAccept" : "credit.row.toAcceptEditor", { amount: toAccept?.usd_cents != null ? moneyLabel(toAccept.usd_cents, "USD") : "" })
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
                    : !data.contract.signed && data.lines.some((l) => l.state === "pending" || l.state === "to_accept")
                      ? t(data.contract.new_owner ? "credit.agreementNewOwner" : "credit.agreementNewVersion")
                      : t("onboard.v5.creditsOpen"),
      guarantor: data.guarantor ? guarantorSays(data.guarantor, t, lng) : "",
      payments: t("onboard.v5.payOn"),
    };
    return (
      <>
        {testBand}
        {!canEdit ? (
          <View style={styles.ownerOnly}>
            <Icon name="info" size={18} color={colors.muted} />
            <Text role="small" tone="muted" style={styles.flex}>
              {t("onboard.ownerOnly")}
            </Text>
          </View>
        ) : null}
        <SetupSteps
          title={t(data.guarantor ? "guarantor.setupTitle" : "offers.setupTitle")}
          guarantor={data.guarantor !== null}
          three={three}
          current={current}
          say={say}
          action={{
            stripe: (
              <>
                {second ? <Pill head label={second.label} disabled={pending} onPress={() => stripe(second.act)} /> : null}
                <Pill head primary label={busy === "stripe" ? "Opening…" : copy.button} disabled={pending} onPress={() => stripe(copy.act)} />
              </>
            ),
            credits: <CreditBox input={creditInput} setup={three.credits} refetch={reread} onError={setError} onStripe={() => stripe(copy.act)} t={t} lng={lng} />,
            guarantor: data.guarantor ? <GuarantorBox setup placeId={placeId} guarantor={data.guarantor} canEdit={canEdit} refetch={refetch} onError={setError} t={t} lng={lng} /> : null,
          }}
        />
        {errorBox}
      </>
    );
  }

  return (
    <>
      {testBand}

      {/* SWITCHES */}
      <PlainCard title={t("offers.switchesTitle")}>
        {notes.length > 0 ? (
          <FreeRow style={styles.notes}>
            {notes.map((n, i) => (
              <Text key={i} role="small" tone="statusAmberInk">
                {n}
              </Text>
            ))}
          </FreeRow>
        ) : null}
        <SwitchesList rows={rows} t={t} />
        {/* A cash payment still waiting for Received: only if one exists. */}
        {data.cashDue.map((row) => (
          <FreeRow key={row.attempt_id} style={styles.cashRow}>
            <Text role="small" tone="muted" style={styles.flex}>
              <Text role="label" style={styles.num}>
                {row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : t("offers.inCredits", { amount: moneyLabel(row.credit_cents ?? 0, currency) })}
              </Text>
              {` · ${row.guest_label} · ${when(row.created_at, data.timezone, lng)}`}
            </Text>
            <Pill primary label={receiving === row.attempt_id ? t("offers.saving") : "Received"} disabled={!canEdit || receiving !== null} onPress={() => receive(row)} />
          </FreeRow>
        ))}
      </PlainCard>

      {/* ACCOUNTS (the web's AccountsCard): Stripe account, Credit Account,
          Credit line, in that order. */}
      <View onLayout={(e) => (spots.current.stripe = e.nativeEvent.layout.y)}>
        <PlainCard title={t("offers.accountsTitle")}>
          <AccountRow label="Stripe account" status={STAGE[stage] ?? STAGE.onboarding} actions={stripeButton}>
            <Text role="small">{ready ? [account.country ? countryName(account.country, lng) : null, stripeLine].filter(Boolean).join(" · ") : stripeLine}</Text>
          </AccountRow>
          <View onLayout={(e) => (spots.current.credit = e.nativeEvent.layout.y)}>
            <CreditBox input={creditInput} refetch={async () => (await refetch()) !== null} onError={setError} onStripe={() => stripe(copy.act)} t={t} lng={lng} guarantor={data.guarantor ? <GuarantorBox setup={false} placeId={placeId} guarantor={data.guarantor} canEdit={canEdit} refetch={refetch} onError={setError} t={t} lng={lng} /> : null} />
          </View>
          <FreeRow>
            <Text role="voucherNote" tone="muted">
              {t("credit.honored")}
            </Text>
          </FreeRow>
        </PlainCard>
      </View>

      {/* ACTIVITY (the web's ActivityBanner, MESITA-6807): the way from
          settings to the money. */}
      <PlainCard title={t("offers.activityTitle")} sub={t("offers.activityLine")}>
        <View style={styles.activity}>
          <Pill head label="See activity" onPress={() => router.push(placeHref(placeId, "customers") as Href)} />
          <Pill head primary label="See payouts" onPress={() => router.push(placeHref(placeId, "payouts") as Href)} />
        </View>
      </PlainCard>

      {checking && !error ? (
        <Text role="small" tone="muted">
          {t("onboard.stripeChecking")}
        </Text>
      ) : null}
      {errorBox}
      {!canEdit ? (
        <Text role="small" tone="muted">
          {t("offers.readOnly")}
        </Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  ownerOnly: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, paddingHorizontal: 20, paddingVertical: space.md, borderRadius: radius["2xl"], backgroundColor: colors.fill },
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  boneTop: { height: 120, borderRadius: radius["2xl"] },
  bone: { height: 420, borderRadius: radius["2xl"] },
  testBand: { gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius["2xl"], backgroundColor: colors.testBanner },
  notes: { gap: space.xs, paddingVertical: space.md, backgroundColor: colors.statusAmber },
  cashRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md },
  activity: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.lg },
  flex: { flex: 1, minWidth: 0 },
  stripe: { height: 40, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.stripe },
  dim: { opacity: disabledOpacity },
  underline: { textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
});
