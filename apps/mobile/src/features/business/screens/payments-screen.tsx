import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyState, type MoneySettings } from "@/generated/shared/money-state";
import { moneyLabel } from "@/generated/shared/lib/money";
import { TEST_BAND_TEXT } from "@/generated/shared/lib/test-band";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import { TAB_META } from "../access/menu";
import { businessKeys, useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { openPaymentDashboard } from "../monitor/api";
import { when } from "../monitor/model";
import { CreditBox, CreditDecisionNotice, creditSetupDone } from "../payments/credit-box";
import { MesitaFeeRow } from "../payments/mesita-fee-row";
import { PAYMENT_NAMES, SwitchesList, type SwitchRow } from "../payments/switches-list";
import { onboardSteps, placeOnboarded, type OnboardingState } from "../payments/onboarding";
import { currentStep, HowItWorks, Progress, STEPS, StepCard } from "../payments/onboarding-view";
import { getPayments, receiveCash, setPayment, startOnboarding, type CashDue, type OffersPackage, type PaymentAccount, type PlacePayments, type StripeStage } from "../payments/api";
import { afterReceive, attempt, CARDS_KEY, OFFER_KEYS, PACKAGE_SEED, pausedWhy, payBillSwitch, saveSwitch, stripeTakesCards, type OfferKey, type SwitchKey } from "../payments/rules";

// MANAGE › PAYMENTS, PART I (web-business payments/PaymentsPanel, StripeRow,
// VoucherSplit): one column, the web's order: the test band, Stripe, Buy
// Credits (Small · Big, each its switch and "?"; Medium went off sale, MESITA-6667), Pay Bill and the
// cash waiting for Received; Credit (../payments/credit-box) sits between
// Stripe and Buy Credits, with Mesita's unread decision above all. A switch
// saves at once, one key a call; the decisions are ../payments/rules
// (saveSwitch, afterReceive) and ../payments/credit.
// TWO VIEWS (web payments/page, MESITA-6353): a place whose first credit
// line was never approved sees the onboarding view instead (How it works,
// Progress, the three steps holding the same Stripe, Agreement and Credit
// line rows); one-way, and an unread step counts as onboarded.
// BIDS (MESITA-6544, web payments/BidsCard): after Pay Bill, only with the
// `bids` flag: Take bids (key `bids`, default On, Off with no confirm),
// where the notifications go (Edit opens General), accepted by hand.
// No fee breakdown here since MESITA-6735 (the web's MESITA-6731, Pato:
// "avoid redundancies, no Analytics on the Payments page"): the numbers live
// under the Analytics row.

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
  restricted: { label: "Restricted", tone: "red" },
};
const pct = (bps: number) => `${bps / 100}%`;

/** The Stripe row's line (a catalog key) and its button, as on web. */
function accountCopy(a: PaymentAccount): { line: string; count?: number; button: string; open: boolean } {
  switch (a.state) {
    case "none":
      return { line: a.other_mode ? "offers.stripeOtherMode" : "offers.stripeNone", button: "Connect Stripe", open: false };
    case "restricted":
      return { line: a.requirements_due > 0 ? "offers.stripeNeeds" : "offers.stripeReviewing", count: a.requirements_due, button: "Finish setup", open: false };
    case "ready":
      return { line: a.payouts_enabled ? "offers.stripePayoutsOn" : "offers.stripePayoutsPending", button: "Open Stripe", open: true };
    default:
      return { line: "offers.stripeOnboarding", button: "Continue setup", open: false };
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
      ) : (
        <Panel placeId={placeId} data={read.data} onboarding={onboarding} queryKey={key} refetch={async () => {
          const r = await read.refetch();
          return r.isError ? null : (r.data ?? null);
        }} t={t} lng={lng} bidsOn={bidsOn} scrollTo={scrollTo} />
      )}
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
  const client = useQueryClient();
  const [bidsBusy, setBidsBusy] = useState(false);
  const [busy, setBusy] = useState<SwitchKey | "stripe" | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // Credit opens itself while the setup is unfinished at load, as on web.
  const [creditOpen, setCreditOpen] = useState(() => !creditSetupDone(data.contract, data.lines));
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
  const limit = data.creditLimit;
  const payBill = payBillSwitch(settings);
  // Mesita Payments (MESITA-6656, web PaymentsPanel's twin): as stored; On needs Stripe.
  const cardsOn = settings[CARDS_KEY] === true;
  const pkg = data.package ?? PACKAGE_SEED;
  // Where the Stripe card and the Credit box sit in the page, for the step links.
  const spots = useRef<{ stripe: number | null; credit: number | null }>({ stripe: null, credit: null });
  /** The paused line's next step (web PaymentsPanel `step`): Credit opens before the page scrolls to it. */
  const step = (text: string, to: "stripe" | "credit") => (
    <Text
      role="small"
      tone="statusAmberInk"
      style={styles.underline}
      accessibilityRole="link"
      onPress={() => {
        if (to === "credit") setCreditOpen(true);
        const y = spots.current[to];
        if (y !== null) scrollTo(y);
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

  async function stripe() {
    setBusy("stripe");
    setError(null);
    setChecking(false);
    try {
      if (accountCopy(account).open) {
        const r = await attempt(openPaymentDashboard(placeId));
        if (!r.ok) return setError(r.error);
        await WebBrowser.openBrowserAsync(r.data);
        void refetch();
        return;
      }
      const path = `/business/place/${placeId}/payments`;
      const r = await attempt(startOnboarding(placeId, webReturnUrl(path)));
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
    if (!onboardingView || !pendingLine) return;
    const timer = setInterval(() => void refetch(), 60_000);
    return () => clearInterval(timer);
  }, [onboardingView, pendingLine, refetch]);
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
  const stripeRow = (
    <>
        <View style={styles.head}>
          <View style={[styles.mark, { backgroundColor: colors.stripe }]}>
            <Icon name="badge-dollar-sign" size={22} color={colors.onBusiness} />
          </View>
          <View style={styles.flex}>
            <Text role="strong" accessibilityRole="header">
              Stripe
            </Text>
            <Text role="small" tone="muted">
              {ready ? [account.country ? countryName(account.country, lng) : null, stripeLine].filter(Boolean).join(" · ") : stripeLine}
            </Text>
          </View>
        </View>
        <View style={styles.controls}>
          <StatusBox status={STAGE[stage] ?? STAGE.onboarding} />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: busy === "stripe", disabled: pending }}
            disabled={pending}
            onPress={() => void stripe()}
            style={({ pressed }) => [styles.stripe, (pressed || pending) && styles.dim]}
          >
            <Text role="button" style={styles.onStripe}>
              {busy === "stripe" ? "Opening…" : copy.button}
            </Text>
            {ready && busy !== "stripe" ? <Icon name="external-link" size={16} color={colors.onBusiness} /> : null}
          </Pressable>
        </View>
    </>
  );
  const notices = (
    <>
      {checking && !error ? (
        <Text role="small" tone="muted">
          {t("onboard.stripeChecking")}
        </Text>
      ) : null}
      {error ? (
        <View style={styles.error} accessibilityRole="alert">
          <Text role="small" tone="danger">
            {error}
          </Text>
        </View>
      ) : null}
    </>
  );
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
        explanation: t("offers.explainVoucher", { pays: moneyLabel(price, currency), gets: moneyLabel(credit, currency) }),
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
  if (!takesCards) notes.push(step(t("offers.needStripe"), "stripe"));
  else if (!data.signed) notes.push(step(t("offers.needAgreement"), "credit"));
  if (payBill.byMesita) notes.push(t("offers.payBillByMesita"));
  if (why) {
    notes.push(
      why === "no_line" ? (
        <>
          {t("offers.pausedNoLine")} {pendingLine ? `${t("offers.creditWaiting")}.` : <>{step(t("offers.pausedNoLineLink"), "credit")}.</>}
        </>
      ) : why === "limit" && limit ? (
        <>
          {t("offers.pausedLimit", { amount: moneyLabel(limit.outstanding_cents, limit.currency) })} {step(t("offers.pausedLimitLink"), "credit")}.
        </>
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
    const current = currentStep(steps);
    const stripeLine = steps.stripe === "done" ? t("onboard.stripe.done") : steps.stripe === "unknown" ? t("onboard.stripe.unknown") : t("onboard.stripe.open");
    const accountLine = steps.account === "done" || steps.account === "locked" || steps.account === "unknown" ? t(`onboard.account.${steps.account}`) : t("onboard.account.open");
    const lineLine = steps.line === "locked" ? t(onboarding.stripe_ready === true ? "onboard.line.locked" : "onboard.line.lockedBoth") : t(`onboard.line.${steps.line}`);
    const credit = (part: "agreement" | "line") => (
      <CreditBox input={creditInput} part={part} open onToggle={() => undefined} refetch={async () => (await refetch()) !== null} onError={setError} onStripe={() => void stripe()} t={t} lng={lng} />
    );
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
        <HowItWorks data={data} t={t} />
        <Progress steps={steps} current={current} t={t} />
        <StepCard n={1} title={STEPS[0].title} line={stripeLine} status={steps.stripe} current={current === "stripe"}>
          {stripeRow}
        </StepCard>
        <StepCard n={2} title={STEPS[1].title} line={accountLine} status={steps.account} current={current === "account"}>
          {steps.account === "locked" || steps.account === "unknown" ? null : credit("agreement")}
        </StepCard>
        <StepCard n={3} title={STEPS[2].title} line={lineLine} status={steps.line} current={current === "line"}>
          {steps.line === "locked" || steps.line === "unknown" ? null : credit("line")}
          {steps.line === "rejected" ? (
            <View style={styles.rejected}>
              <Text role="small">{steps.rejection ? t("credit.decisionReason", { reason: steps.rejection }) : t("credit.decisionNoReason")}</Text>
            </View>
          ) : null}
        </StepCard>
        {/* The switches, every one locked, end the steps (the web's
            OnboardingView, MESITA-6713): what turns on once step 3 is approved. */}
        <View style={[styles.card, styles.flush]}>
          <Text role="heading" accessibilityRole="header" style={styles.boxTitle}>
            {t("offers.switchesTitle")}
          </Text>
          <View style={styles.ruleTop}>
            <SwitchesList rows={rows} t={t} preview />
          </View>
        </View>
        {notices}
      </>
    );
  }

  return (
    <>
      {testBand}

      {/* SWITCHES */}
      <View style={[styles.card, styles.flush]}>
        <Text role="heading" accessibilityRole="header" style={styles.boxTitle}>
          {t("offers.switchesTitle")}
        </Text>
        {notes.length > 0 ? (
          <View style={styles.notes}>
            {notes.map((n, i) => (
              <Text key={i} role="small" tone="statusAmberInk">
                {n}
              </Text>
            ))}
          </View>
        ) : null}
        <View style={styles.ruleTop}>
          <SwitchesList rows={rows} t={t} />
        </View>
        {/* A cash payment still waiting for Received: only if one exists. */}
        {data.cashDue.map((row) => (
          <View key={row.attempt_id} style={[styles.between, styles.cashRow]}>
            <View style={styles.flex}>
              <Text role="label" style={styles.num}>
                {row.cash_cents > 0 ? moneyLabel(row.cash_cents, currency) : t("offers.inCredits", { amount: moneyLabel(row.credit_cents ?? 0, currency) })}
              </Text>
              <Text role="caption" tone="muted">
                {row.guest_label} · {when(row.created_at, data.timezone, lng)}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={!canEdit || receiving !== null}
              onPress={() => receive(row)}
              style={({ pressed }) => [styles.action, (pressed || !canEdit || receiving !== null) && styles.dim]}
            >
              <Text role="button" tone="onBusiness">
                {receiving === row.attempt_id ? t("offers.saving") : "Received"}
              </Text>
            </Pressable>
          </View>
        ))}
      </View>

      {/* ACCOUNTS (the web's AccountsCard): Stripe account, Credit Account,
          Credit line, in that order; then the bid fee card with its flag. */}
      <Text role="heading" accessibilityRole="header">
        {t("offers.accountsTitle")}
      </Text>
      <View style={styles.card} onLayout={(e) => (spots.current.stripe = e.nativeEvent.layout.y)}>
        {stripeRow}
      </View>
      <View onLayout={(e) => (spots.current.credit = e.nativeEvent.layout.y)}>
        <CreditBox
          input={creditInput}
          open={creditOpen}
          onToggle={() => setCreditOpen((o) => !o)}
          refetch={async () => (await refetch()) !== null}
          onError={setError}
          onStripe={() => void stripe()}
          t={t}
          lng={lng}
        />
      </View>
      {data.bidFee ? (
        <View style={styles.card}>
          <MesitaFeeRow placeId={placeId} initial={data.bidFee} canEdit={data.canEdit} t={t} lng={lng} onError={setError} />
        </View>
      ) : null}

      {notices}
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
  rejected: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.statusRed },
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  boneTop: { height: 120, borderRadius: radius["2xl"] },
  bone: { height: 420, borderRadius: radius["2xl"] },
  testBand: { gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius["2xl"], backgroundColor: colors.testBanner },
  card: { gap: space.lg, padding: 20, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  // The Switches box (MESITA-6726): edge to edge, its rows ruled.
  flush: { gap: 0, padding: 0, overflow: "hidden" },
  boxTitle: { paddingHorizontal: space.lg, paddingVertical: 14 },
  notes: { gap: 4, paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.statusAmber },
  ruleTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  cashRow: { paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 40, height: 40, borderRadius: radius.xl, alignItems: "center", justifyContent: "center" },
  markOn: { backgroundColor: colors.business },
  markOff: { backgroundColor: colors.fill },
  flex: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md },
  stripe: { height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.stripe },
  onStripe: { color: colors.onBusiness },
  dim: { opacity: disabledOpacity },
  underline: { textDecorationLine: "underline" },
  paused: { padding: space.md, borderRadius: radius.xl, backgroundColor: colors.statusAmber },
  tile: { gap: space.md, padding: space.lg, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border },
  help: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  sum: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  bonus: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  bonusOff: { backgroundColor: colors.fillSoft },
  pair: { flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.border },
  vrule: { width: 1, backgroundColor: colors.border },
  figure: { flex: 1, gap: 2, paddingHorizontal: space.md, paddingVertical: space.sm },
  num: { fontVariant: ["tabular-nums"] },
  foot: { paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  between: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  cash: { paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  action: { height: 36, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.business },
  error: { padding: space.md, borderRadius: radius.xl, backgroundColor: colors.dangerSoft },
  sheet: { gap: space.lg, paddingBottom: space.xxl },
  splitRow: { paddingVertical: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  close: { alignSelf: "flex-end", height: 44, justifyContent: "center", paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: colors.fill },
});
