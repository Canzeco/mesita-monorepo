import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import type { StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { moneyState, type MoneySettings } from "@/generated/shared/money-state";
import { moneyLabel } from "@/generated/shared/lib/money";
import { TEST_BAND_TEXT } from "@/generated/shared/lib/test-band";
import { openCheckout, webReturnUrl } from "@/lib/web-return";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import { businessKeys } from "../access/queries";
import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { SetUpPayments } from "../components/set-up-payments";
import { ErrorLine, FreeRow, PlainCard } from "../components/settings-card";
import { openPaymentDashboard } from "../monitor/api";
import { when } from "../monitor/model";
import { AccountRow } from "./account-row";
import { CardColorBox } from "./card-color-box";
import { CreditBox } from "./credit-box";
import { SpecialBox } from "./special-box";
import { specialSwitchRows } from "./special";
import { guarantorSays } from "./guarantor";
import { GuarantorBox } from "./guarantor-box";
import { feePct, PAYMENT_NAMES, SwitchesList, type SwitchRow } from "./switches-list";
import { onboardSteps, placeOnboarded, stepStates, type OnboardingState } from "./onboarding";
import { SetupSteps } from "./onboarding-view";
import { confirmAccount, receiveCash, setPayment, startOnboarding, type CashDue, type OffersPackage, type PaymentAccount, type PlacePayments, type StripeStage } from "./api";
import { afterReceive, attempt, OFFER_KEYS, PACKAGE_SEED, PAY_BILL_KEY, pausedWhy, payBillSwitch, saveSwitch, stripeTakesCards, type OfferKey, type SwitchKey } from "./rules";


// Commerce's panel (screens/payments-screen.tsx), one of its two views
// (MESITA-7587, the web's sub-page bar): ACCOUNT (`setup`) is the setup steps
// until the place is onboarded, then the Accounts card; SELL (`manage`) is
// what guests can buy, padlocked until the place is onboarded.
export type CommercePane = "setup" | "manage";
export type CommerceAim = "stripe" | "credit";

/** The view Commerce opens on (web routes.commerceLanding): Account until
 *  the place is onboarded or when Stripe sends the owner back, then Sell. */
export function commerceLanding(onboarded: boolean, fromStripe = false): CommercePane {
  return fromStripe || !onboarded ? "setup" : "manage";
}

const BASE: Record<string, number> = { MXN: 200, USD: 10, CAD: 10 };
const OFFER_ROWS: { key: OfferKey; name: string; field: keyof OffersPackage; times: number }[] = [
  { key: "voucher_200", name: PAYMENT_NAMES.small, field: "small_bonus_bps", times: 1 },
  { key: "voucher_1000", name: PAYMENT_NAMES.medium, field: "medium_bonus_bps", times: 2.5 },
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


export function Panel({
  placeId,
  data,
  onboarding,
  queryKey,
  refetch,
  t,
  lng,
  bidsOn,
  scrollTo,
  view,
  onView,
  aim = null,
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
  /** Account or Sell; the screen's picker owns it. */
  view: CommercePane;
  /** Opens a view; `to` is the Account row a step link scrolls to. */
  onView: (view: CommercePane, to?: CommerceAim) => void;
  /** The row Account opens at (the route's `to`). */
  aim?: CommerceAim | null;
}) {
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
  const live = data.lines.some((l) => l.state === "live");
  const pendingLine = data.lines.some((l) => l.state === "pending");
  const waiting = pendingLine || !!data.special?.lines.some((l) => l.state === "pending") || data.guarantor?.state === "invited";
  const limit = data.creditLimit;
  const payBill = payBillSwitch(settings);
  const pkg = data.package ?? PACKAGE_SEED;
  // Where the Accounts card sits in the page and its credit rows in the card, for the step links.
  const spots = useRef({ stripe: 0, credit: 0 });
  // The step a link asked for is scrolled to once, when Account is laid out.
  const aimed = useRef(false);
  /** The paused line's next step (web PaymentsPanel `step`): it lives on Sell
   *  and opens Account at its row. */
  const step = (text: string, to: "stripe" | "credit") => (
    <Text
      role="small"
      tone="statusAmberInk"
      style={styles.underline}
      accessibilityRole="link"
      onPress={() => onView("setup", to)}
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
    const name = OFFER_ROWS.find((r) => r.key === k)?.name ?? "this offer";
    Alert.alert(t("offers.turnOffTitle", { name }), t("offers.turnOffVoucher"), [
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
            const next = afterReceive(r);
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
  const creditInput = { placeId, canEdit, currency, currencyOpen: data.currencyOpen, contract: data.contract, limit: data.creditLimit, lines: data.lines, catalog: data.creditCatalog };

  // THE SWITCHES (MESITA-6726, the web's MESITA-6713 board V5): Bill,
  // Voucher - Small, Medium and Big, Bid; each its explanation, Mesita's fee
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
    const feeBps = rates?.voucher_bps ?? data.feeBps ?? null;
    return [
      {
        key: r.key,
        kind: "voucher" as const,
        name: r.name,
        bonus: `+${feePct(bps)}`,
        // MESITA-6768: Mesita's share is taken at the charge; the server's split.
        explanation:
          cat?.fee_cents != null && cat.place_cents != null && feeBps != null
            ? t("offers.explainVoucherNet", {
                pays: moneyLabel(price, currency),
                net: moneyLabel(cat.place_cents, currency),
                pct: feePct(feeBps),
                fee: moneyLabel(cat.fee_cents, currency),
                gets: moneyLabel(credit, currency),
              })
            : t("offers.explainVoucher", { pays: moneyLabel(price, currency), gets: moneyLabel(credit, currency) }),
        feeBps,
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
      key: PAY_BILL_KEY,
      kind: "bill",
      name: PAYMENT_NAMES.bill,
      explanation: t("offers.explainBill"),
      feeBps: rates?.bill_bps ?? null,
      // Always on (MESITA-7661, the web's row): a pill and one line, never a
      // switch. Only Mesita's own switch stops it, and the pill says so.
      status: t(payBill.byMesita ? "offers.offByMesita" : "offers.alwaysOn"),
      note: payBill.byMesita ? null : t("offers.alwaysOnWhy"),
      on: true,
      locked: true,
    },
    ...voucherRows,
    // MESITA-7726: Special after Big; none with the gate off.
    ...specialSwitchRows(data.special, currency, t),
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
    const status = stepStates(steps, data.guarantor);
    // A signature or a request moves the frame's onboarding state too.
    const reread = async () => {
      void client.invalidateQueries({ queryKey: businessKeys.place(guestId, placeId) });
      return (await refetch()) !== null;
    };
    const say = {
      account: t(status.account === "done" ? "onboard.termsDone" : status.account === "unknown" ? "onboard.unread" : "onboard.termsOpen"),
      guarantor: data.guarantor ? guarantorSays(data.guarantor, t, lng) : "",
      stripe:
        status.stripe === "done"
          ? t("onboard.stripeDone")
          : status.stripe === "unknown"
            ? t("onboard.stripeUnread")
            : checking
              ? t("onboard.stripeChecking")
              : account.state === "none" || status.stripe === "locked"
                ? t("onboard.stripeOpen")
                : stripeLine,
      // The step's own line follows Prepaid capacity; each row says the rest.
      limits:
        status.limits === "done"
          ? t("onboard.limitsDone")
          : status.limits === "unknown"
            ? t("onboard.unread")
            : status.limits === "review"
              ? steps.approved
                ? t("onboard.approvalDone")
                : t("onboard.approvalReview")
              : status.limits === "rejected"
                ? t("onboard.requestRejected")
                : t("onboard.requestOpen"),
    };
    // Sell waits behind the padlock until the steps are done (web SetUpPaymentsPanel).
    if (view === "manage") return <SetUpPayments t={t} body={t("offers.lockedBody")} onOpen={() => onView("setup")} />;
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
          status={status}
          say={say}
          action={{
            stripe: (
              <>
                {second ? <Pill head label={second.label} disabled={pending} onPress={() => stripe(second.act)} /> : null}
                <Pill head primary label={busy === "stripe" ? "Opening…" : copy.button} disabled={pending} onPress={() => stripe(copy.act)} />
              </>
            ),
            account: <CreditBox input={creditInput} setup="account" refetch={reread} onError={setError} t={t} lng={lng} />,
            guarantor: data.guarantor ? <GuarantorBox setup placeId={placeId} guarantor={data.guarantor} canEdit={canEdit} refetch={refetch} onError={setError} t={t} lng={lng} /> : null,
          }}
          below={{
            // MESITA-7752: Prepaid capacity, required; Mesita Capital, optional,
            // only when the server sent `special`.
            limits: (
              <>
                <CreditBox input={creditInput} setup="request" refetch={reread} onError={setError} t={t} lng={lng} />
                {data.special ? (
                  <SpecialBox setup canEdit={canEdit} placeId={placeId} special={data.special} currency={currency} agreementSigned={data.contract.signed} refetch={reread} onError={setError} onSign={() => undefined} t={t} lng={lng} />
                ) : null}
              </>
            ),
          }}
        />
        {errorBox}
      </>
    );
  }

  if (view === "manage") {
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
        {/* MESITA-8093: the day the catalog moved, the web's line. */}
        <FreeRow>
          <Text role="small" tone="muted">
            {t("offers.vouchersChanged")}
          </Text>
        </FreeRow>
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
      {data.card ? <CardColorBox placeId={placeId} card={data.card} canEdit={canEdit} onSaved={(color) => patch((d) => ({ ...d, card: d.card && { ...d.card, color } }))} onError={setError} t={t} /> : null}
      {errorBox}
      {!canEdit ? (
        <Text role="small" tone="muted">
          {t("offers.readOnly")}
        </Text>
      ) : null}
    </>
    );
  }

  return (
    <>
      {testBand}

      {/* ACCOUNTS (the web's AccountsCard): Stripe account, Merchant account,
          Balance limit, in that order. */}
      <View
        onLayout={(e) => {
          spots.current.stripe = e.nativeEvent.layout.y;
          if (!aim || aimed.current) return;
          aimed.current = true;
          // The credit rows inside measure in the same pass; scroll after it.
          setTimeout(() => scrollTo(spots.current.stripe + (aim === "credit" ? spots.current.credit : 0)), 0);
        }}
      >
        <PlainCard title={t("offers.accountsTitle")}>
          <AccountRow label="Stripe account" status={STAGE[stage]} actions={stripeButton}>
            <Text role="small">{ready ? [account.country ? countryName(account.country, lng) : null, stripeLine].filter(Boolean).join(" · ") : stripeLine}</Text>
          </AccountRow>
          <View onLayout={(e) => (spots.current.credit = e.nativeEvent.layout.y)}>
            <CreditBox input={creditInput} refetch={async () => (await refetch()) !== null} onError={setError} t={t} lng={lng} guarantor={data.guarantor ? <GuarantorBox setup={false} placeId={placeId} guarantor={data.guarantor} canEdit={canEdit} refetch={refetch} onError={setError} t={t} lng={lng} /> : null} />
          </View>
          {/* MESITA-7726: the second capacity box, only when the server sent `special`. */}
          {data.special ? (
            <SpecialBox canEdit={canEdit} placeId={placeId} special={data.special} currency={currency} agreementSigned={data.contract.signed} refetch={async () => (await refetch()) !== null} onError={setError} onSign={() => scrollTo(spots.current.stripe + spots.current.credit)} t={t} lng={lng} />
          ) : null}
          <FreeRow>
            <Text role="voucherNote" tone="muted">
              {t("credit.honored")}
            </Text>
          </FreeRow>
        </PlainCard>
      </View>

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
  testBand: { gap: 2, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius["2xl"], backgroundColor: colors.testBanner },
  notes: { gap: space.xs, paddingVertical: space.md, backgroundColor: colors.statusAmber },
  cashRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md },
  flex: { flex: 1, minWidth: 0 },
  stripe: { height: 40, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.stripe },
  dim: { opacity: disabledOpacity },
  underline: { textDecorationLine: "underline" },
  num: { fontVariant: ["tabular-nums"] },
});
