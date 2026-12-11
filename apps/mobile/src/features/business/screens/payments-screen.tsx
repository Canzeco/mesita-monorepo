import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Skeleton } from "@/components/skeleton";
import { SplitBar, type SplitPart } from "@/components/split-bar";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyState, type MoneySettings } from "@/generated/shared/money-state";
import { moneyLabel } from "@/generated/shared/lib/money";
import { TEST_BAND_TEXT } from "@/generated/shared/lib/test-band";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { colors, disabledOpacity, radius, space } from "@/theme";

import { TAB_META, placeHref } from "../access/menu";
import { businessKeys, useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { openPaymentDashboard } from "../monitor/api";
import { when } from "../monitor/model";
import { CreditBox, CreditDecisionNotice, creditSetupDone } from "../payments/credit-box";
import { LedgerBox } from "../payments/ledger-box";
import { MesitaFeeRow } from "../payments/mesita-fee-row";
import { onboardSteps, placeOnboarded, type OnboardingState } from "../payments/onboarding";
import { currentStep, HowItWorks, Progress, STEPS, StepCard } from "../payments/onboarding-view";
import { getPayments, receiveCash, setPayment, startOnboarding, type CashDue, type OffersPackage, type PaymentAccount, type PlacePayments, type StripeStage, type VoucherLine } from "../payments/api";
import { afterReceive, attempt, CARDS_KEY, OFFER_KEYS, PACKAGE_SEED, PAY_BILL_KEY, pausedWhy, payBillSwitch, saveSwitch, stripeTakesCards, type OfferKey, type SwitchKey } from "../payments/rules";

// MANAGE › PAYMENTS, PART I (web-business payments/PaymentsPanel, StripeRow,
// VoucherSplit): one column, the web's order: the test band, Stripe, Buy
// Credits (Small · Medium · Big, each its switch and "?"), Pay Bill and the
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
// THE FEE BREAKDOWN (MESITA-6649, web payments/FeeLedger): first in the
// management view, ../payments/ledger-box.

const BASE: Record<string, number> = { MXN: 100, USD: 5, CAD: 5 };
const OFFER_ROWS: { key: OfferKey; name: string; note: string; field: keyof OffersPackage; times: number }[] = [
  { key: "voucher_200", name: "Small", note: "offers.noteMany", field: "small_bonus_bps", times: 1 },
  { key: "voucher_1000", name: "Medium", note: "offers.noteMany", field: "medium_bonus_bps", times: 10 },
  { key: "voucher_5000", name: "Big", note: "offers.noteOne", field: "big_bonus_bps", times: 100 },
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

/** "after 3 hours" from the bonus wait in seconds. */
function after(sec: number | null, t: BusinessT): string {
  if (sec === null || sec <= 0) return sec === 0 ? t("offers.rightAway") : t("offers.later");
  const hours = sec / 3600;
  return Number.isInteger(hours) ? t("offers.afterHours", { count: hours }) : t("offers.afterMinutes", { count: Math.round(sec / 60) });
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
  const router = useRouter();
  const [bidsBusy, setBidsBusy] = useState(false);
  const [busy, setBusy] = useState<SwitchKey | "stripe" | null>(null);
  const [receiving, setReceiving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [split, setSplit] = useState<{ name: string; line: VoucherLine } | null>(null);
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
  const room = limit?.limit_cents != null && live;
  const payBill = payBillSwitch(settings);
  // Mesita Payments (MESITA-6656, web PaymentsPanel's twin): as stored; On needs Stripe.
  const cardsOn = settings[CARDS_KEY] === true;
  const vouchersOn = OFFER_KEYS.filter((k) => settings[k]).length;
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
    const name = k === PAY_BILL_KEY ? "Pay Bill" : k === CARDS_KEY ? "Mesita Payments" : (OFFER_ROWS.find((r) => r.key === k)?.name ?? "this offer");
    const body = k === PAY_BILL_KEY ? t("offers.turnOffPayBill") : k === CARDS_KEY ? t("offers.turnOffPayCards") : t("offers.turnOffVoucher");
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
  const blocked = modulesOn ? null : !takesCards ? t("offers.needStripe") : t("offers.needAgreement");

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
        {notices}
      </>
    );
  }

  return (
    <>
      {testBand}

      {/* MESITA-6649: the fee breakdown first, as on web; a failed read hides only it. */}
      {data.ledger ? <LedgerBox ledger={data.ledger} timezone={data.timezone} t={t} lng={lng} /> : null}

      <View style={styles.card} onLayout={(e) => (spots.current.stripe = e.nativeEvent.layout.y)}>
        {stripeRow}
      </View>

      {/* MESITA FEE (MESITA-6648), as on web: under Stripe, only with the
          bid_fee_charge flag on. */}
      {data.bidFee ? (
        <View style={styles.card}>
          <MesitaFeeRow placeId={placeId} initial={data.bidFee} canEdit={data.canEdit} t={t} lng={lng} onError={setError} />
        </View>
      ) : null}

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

      <View style={styles.card}>
        <Head icon="coins" title="Buy Credits" line={t("offers.buyCreditsAbout")} note={blocked} right={<StatusBox status={{ label: t("offers.countOn", { on: vouchersOn, total: OFFER_KEYS.length }), tone: "grey" }} />} />
        {why ? (
          <View style={styles.paused}>
            <Text role="small" tone="statusAmberInk">
              {why === "no_line" ? (
                // Once a request waits, it says so instead of inviting another.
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
              )}
            </Text>
          </View>
        ) : null}
        {OFFER_ROWS.map((r) => {
          const isOn = settings[r.key] === true;
          const cat = data.catalog[r.key];
          const fallback = BASE[currency] ? BASE[currency] * 100 * r.times : null;
          const price = cat?.price_cents ?? fallback;
          if (price === null) return null;
          const bps = cat && cat.price_cents > 0 ? Math.round((cat.bonus_cents * 10000) / cat.price_cents) : pkg[r.field];
          const credit = cat?.credit_cents ?? price + Math.floor((price * bps) / 10000);
          const locked = pending || (!isOn && !modulesOn);
          const left = room ? data.stock?.left[r.key] : undefined;
          return (
            <View key={r.key} style={styles.tile}>
              <View style={styles.head}>
                <View style={[styles.mark, isOn ? styles.markOn : styles.markOff]}>
                  <Icon name="ticket" size={22} color={isOn ? colors.onBusiness : colors.muted} />
                </View>
                <View style={styles.flex}>
                  <View style={styles.titleRow}>
                    <Text role="strong" tone={isOn ? "ink" : "muted"}>
                      {r.name}
                    </Text>
                    <StatusBox status={{ label: busy === r.key ? t("offers.saving") : isOn ? t("offers.on") : t("offers.off"), tone: "grey" }} />
                  </View>
                  <Text role="caption" tone="muted">
                    {t(r.note)}
                    {left !== undefined ? ` · ${left === 0 ? t("offers.soldOut") : t("offers.roomFor", { count: left })}` : ""}
                  </Text>
                </View>
                {cat ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`${r.name}: how one sale is divided`} hitSlop={8} onPress={() => setSplit({ name: r.name, line: cat })} style={styles.help}>
                    <Icon name="help-circle" size={20} color={colors.muted} />
                  </Pressable>
                ) : null}
                <Switch on={isOn} pending={locked} onPress={() => (isOn ? askOff(r.key) : void setOffer(r.key, true))} label={`${r.name}: ${isOn ? "on" : "off"}`} />
              </View>
              <View style={styles.sum}>
                <View style={[styles.bonus, isOn ? styles.markOn : styles.bonusOff]}>
                  <Text role="small" tone={isOn ? "onBusiness" : "muted"}>
                    {t("offers.bonusLabel")}
                  </Text>
                  <Text role="heading" tone={isOn ? "onBusiness" : "muted"} style={styles.num}>
                    +{pct(bps)}
                  </Text>
                </View>
                <View style={styles.pair}>
                  <Figure label={t("offers.guestPays")} value={moneyLabel(price, currency)} on={isOn} />
                  <View style={styles.vrule} />
                  <Figure label={t("offers.guestGets")} value={moneyLabel(credit, currency)} on={isOn} />
                </View>
              </View>
            </View>
          );
        })}
        <Text role="caption" tone="muted" style={styles.foot}>
          {["offers.footBonus", "offers.footLine", "offers.footTiming", "offers.footSplit"].map((k) => t(k)).join(" · ")}
        </Text>
      </View>

      <View style={styles.card}>
        <Head
          icon="receipt"
          title="Pay Bill"
          line={payBill.on ? t("offers.payBillOn") : t("offers.payBillOff")}
          note={payBill.byMesita ? t("offers.payBillByMesita") : null}
        />
        <View style={styles.between}>
          <StatusBox status={{ label: busy === PAY_BILL_KEY ? t("offers.saving") : payBill.on ? t("offers.on") : t("offers.off"), tone: "grey" }} />
          <Switch on={payBill.on} pending={pending || payBill.byMesita} onPress={() => (payBill.on ? askOff(PAY_BILL_KEY) : void setOffer(PAY_BILL_KEY, true))} label={`Pay Bill: ${payBill.on ? "on" : "off"}`} />
        </View>
        {/* MESITA PAYMENTS (MESITA-6656): the bill by card through Mesita;
            the place pays only Stripe's fee. The web's row, the same rule. */}
        <View style={[styles.between, styles.cash]}>
          <View style={styles.flex}>
            <Text role="label">Mesita Payments</Text>
            <Text role="caption" tone="muted">
              {t("offers.payCardsLine")}
            </Text>
            {!cardsOn && !takesCards ? (
              <Text role="small" tone="statusAmberInk">
                {t("offers.needStripe")}
              </Text>
            ) : null}
          </View>
          <View style={styles.titleRow}>
            <StatusBox status={{ label: busy === CARDS_KEY ? t("offers.saving") : cardsOn ? t("offers.on") : t("offers.off"), tone: "grey" }} />
            <Switch
              on={cardsOn}
              pending={pending || (!cardsOn && (!takesCards || payBill.byMesita))}
              onPress={() => (cardsOn ? askOff(CARDS_KEY) : void setOffer(CARDS_KEY, true))}
              label={`Mesita Payments: ${cardsOn ? "on" : "off"}`}
            />
          </View>
        </View>
        {data.cashDue.map((row) => (
          <View key={row.attempt_id} style={[styles.between, styles.cash]}>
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
        <Text role="caption" tone="muted" style={styles.foot}>
          {t("offers.payBillFoot")}
        </Text>
      </View>

      {bidsOn ? (
        <View style={styles.card}>
          <Head icon="hand-coins" title="Bids" line={settings.bids !== false ? t("bids.takeBidsOn") : t("bids.takeBidsOff")} />
          <View style={styles.between}>
            <Text role="label">Take bids</Text>
            <View style={styles.titleRow}>
              <StatusBox status={{ label: bidsBusy ? t("offers.saving") : settings.bids !== false ? t("offers.on") : t("offers.off"), tone: "grey" }} />
              <Switch
                on={settings.bids !== false}
                pending={!canEdit || bidsBusy}
                onPress={() => void setBids(settings.bids === false)}
                label={`Take bids: ${settings.bids !== false ? "on" : "off"}`}
              />
            </View>
          </View>
          <View style={[styles.between, styles.cash]}>
            <Text role="small" style={styles.flex}>
              {t("bids.notifications")}
            </Text>
            <Pressable accessibilityRole="link" onPress={() => router.push(placeHref(placeId, "general") as Href)} hitSlop={8}>
              <Text role="label" style={styles.underline}>
                Edit
              </Text>
            </Pressable>
          </View>
          <Text role="small" tone="muted" style={styles.foot}>
            {t("bids.byHand")}
          </Text>
        </View>
      ) : null}

      {notices}
      {!canEdit ? (
        <Text role="small" tone="muted">
          {t("offers.readOnly")}
        </Text>
      ) : null}

      <Sheet open={split !== null} onClose={() => setSplit(null)}>
        {split ? <Split name={split.name} line={split.line} feeBps={data.feeBps} currency={currency} t={t} onClose={() => setSplit(null)} /> : null}
      </Sheet>
    </>
  );
}

function Head({ icon, title, line, note, right }: { icon: IconName; title: string; line: string; note?: string | null; right?: React.ReactNode }) {
  return (
    <View style={styles.head}>
      <View style={[styles.mark, styles.markOff]}>
        <Icon name={icon} size={22} />
      </View>
      <View style={styles.flex}>
        <Text role="strong" accessibilityRole="header">
          {title}
        </Text>
        <Text role="small" tone="muted">
          {line}
        </Text>
        {note ? (
          <Text role="small" tone="statusAmberInk">
            {note}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

function Figure({ label, value, on }: { label: string; value: string; on: boolean }) {
  return (
    <View style={styles.figure}>
      <Text role="caption" tone="muted">
        {label}
      </Text>
      <Text role="label" tone={on ? "ink" : "muted"} style={styles.num}>
        {value}
      </Text>
    </View>
  );
}

/** The "?" panel (web VoucherSplit): two bars, then five lines. Every
 *  amount is the server's; the percentages are the place's own fee. */
function Split({ name, line, feeBps, currency, t, onClose }: { name: string; line: VoucherLine; feeBps: number | null; currency: string; t: BusinessT; onClose: () => void }) {
  const money = (cents: number) => moneyLabel(cents, currency);
  const split = feeBps !== null && line.place_cents !== null && line.fee_cents !== null && line.price_cents > 0 ? { place: line.place_cents, fee: line.fee_cents, bps: feeBps } : null;
  const nowNote =
    line.bonus_cents > 0
      ? t("offers.splitNowLater", { now: money(line.price_cents), bonus: money(line.bonus_cents), when: after(line.bonus_after_sec, t) })
      : t("offers.splitNowOnly", { now: money(line.price_cents) });
  const issued: SplitPart[] = [
    { label: t("offers.splitNow"), cents: line.price_cents, amount: money(line.price_cents), tone: "now" },
    ...(line.bonus_cents > 0 ? [{ label: t("offers.splitBonus"), cents: line.bonus_cents, amount: money(line.bonus_cents), tone: "bonus" as const, note: after(line.bonus_after_sec, t) }] : []),
  ];
  const rows: { label: string; value: string; note?: string; strong?: boolean }[] = [
    { label: t("offers.guestPays"), value: money(line.price_cents), strong: true },
    ...(split
      ? [
          { label: t("offers.splitReceive", { pct: pct(10000 - split.bps) }), value: money(split.place) },
          { label: t("offers.splitFee", { pct: pct(split.bps) }), value: money(split.fee) },
        ]
      : []),
    { label: t("offers.splitIssued"), value: money(line.credit_cents), note: nowNote },
    { label: t("offers.splitLineUsed"), value: money(line.credit_cents) },
  ];
  return (
    <ScrollView contentContainerStyle={styles.sheet}>
      <Text role="heading" accessibilityRole="header">
        {t("offers.splitTitle", { name })}
      </Text>
      <Text role="small" tone="muted">
        {t("offers.splitAbout", { amount: money(line.price_cents) })}
      </Text>
      {split ? (
        <SplitBar
          title={t("offers.splitPaid")}
          total={money(line.price_cents)}
          parts={[
            { label: `${t("offers.splitYou")} · ${pct(10000 - split.bps)}`, cents: split.place, amount: money(split.place), tone: "place" },
            { label: `${t("offers.splitMesita")} · ${pct(split.bps)}`, cents: split.fee, amount: money(split.fee), tone: "mesita" },
          ]}
        />
      ) : (
        <Text role="small" tone="statusAmberInk">
          {t("offers.splitUnknown")}
        </Text>
      )}
      {line.credit_cents > 0 ? <SplitBar title={t("offers.splitIssued")} total={money(line.credit_cents)} parts={issued} /> : null}
      <View>
        {rows.map((r, i) => (
          <View key={r.label} style={[styles.between, styles.splitRow, i > 0 && styles.divider]}>
            <View style={styles.flex}>
              <Text role={r.strong ? "label" : "small"} tone={r.strong ? "ink" : "muted"}>
                {r.label}
              </Text>
              {r.note ? (
                <Text role="caption" tone="muted">
                  {r.note}
                </Text>
              ) : null}
            </View>
            <Text role="label" style={styles.num}>
              {r.value}
            </Text>
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={onClose} style={({ pressed }) => [styles.close, pressed && styles.dim]}>
        <Text role="button">Close</Text>
      </Pressable>
    </ScrollView>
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
