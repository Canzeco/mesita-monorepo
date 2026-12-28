import { useQuery } from "@tanstack/react-query";
import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useRef, type ComponentRef } from "react";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { useSession } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { businessColors as colors, radius, space } from "@/theme";

import { useBusinessBar } from "../access/business-bar";
import { commerceHref, PREPAID_META, prepaidHref, TAB_META } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessLng, useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { CommerceEnded } from "../payments/commerce-end";
import { CreditDecisionNotice } from "../payments/credit-box";
import { placeOnboarded } from "../payments/onboarding";
import { commerceLanding, Panel, type CommerceAim, type CommercePane } from "../payments/payments-panel";
import { getPayments } from "../payments/api";

// PAYMENTS (MESITA-6782, web-business payments/PaymentsPanel): one column,
// the web's order: the test band, Mesita's unread credit decision, Switches
// (Bill · Voucher - Small · Voucher - Big · Bid with its flag, MESITA-6713),
// any cash waiting for Received, then Accounts (Stripe account · Credit
// Account · Credit line and its lines · Mesita fee with its flag). A switch
// saves at once, one key a call; the decisions are ../payments/rules
// (saveSwitch, afterReceive) and ../payments/credit. No numbers here: those
// live under Activity.
// TWO VIEWS (web CommercePage and its sub-page bar, MESITA-7587): ACCOUNT
// (`/payments/setup`) holds the setup steps until the place is onboarded,
// then the Accounts card; SELL (`/payments/manage`)
// holds the switches, padlocked until then. `/payments` alone opens the one
// the place needs now (commerceLanding). Onboarded is one-way, and an
// unread step counts as onboarded. An ended account is one page, no bar.

export function PaymentsScreen({ placeId }: { placeId: string }) {
  const router = useRouter();
  const { view: asked, to } = useLocalSearchParams<{ view?: string; to?: string }>();
  const { guestId } = useSession();
  const flags = useBusinessIdentity().data?.flags;
  const languageOn = flags?.business_language === true;
  const bidsOn = flags?.bids === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  const key = ["business", "payments", guestId, placeId, lng];
  const read = useQuery({ queryKey: key, queryFn: ({ signal }) => getPayments(placeId, lng, signal) });
  const said = useErrorCopy(read.error);
  const frame = useFramePlace(placeId).data;
  const decision = frame?.creditDecision ?? null;
  const specialDecision = read.data?.special?.decision ?? null;
  const onboarding = frame?.onboarding ?? null;
  const meta = TAB_META.payments;
  const inSteps = onboarding !== null && !placeOnboarded(onboarding);
  const view: CommercePane = asked === "manage" ? "manage" : asked === "setup" ? "setup" : commerceLanding(!inSteps);
  // `to`: the Account row a step link on Sell opens at.
  const openView = (v: CommercePane, at?: CommerceAim) => router.replace(`${commerceHref(placeId, v)}${at ? `?to=${at}` : ""}` as Href);
  const aim: CommerceAim | null = view === "setup" && (to === "stripe" || to === "credit") ? to : null;
  const ended = read.data?.commerce && read.data.commerce.status !== "open" ? read.data.commerce : null;
  // Business's one bar (MESITA-8037), which Account wears.
  const businessBar = useBusinessBar(placeId, "setup", t);
  // MESITA-8091: what the place sells (`manage`) is the menu's Prepaid: this
  // page, at its own address, under Prepaid's name and with no bar. An ended
  // account stays Business's one page.
  const prepaid = view === "manage" && ended === null;
  // The paused line's step links (web `#credit-lines` / `#stripe-account`)
  // scroll this page to a box; Panel measures where each box sits.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollTo = (y: number) => scroller.current?.scrollTo({ y: Math.max(0, y - space.lg), animated: true });
  // `/payments` with no view that lands on `manage` moves to its address, so
  // the menu lights Prepaid (the web's CommercePage). It waits for the place's
  // steps to be read: until then the landing is a guess.
  if (asked !== "manage" && asked !== "setup" && view === "manage" && frame !== undefined) return <Redirect href={prepaidHref(placeId) as Href} />;
  return (
    <ScrollView ref={scroller} style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={read.isRefetching} onRefresh={() => void read.refetch()} />}>
      {prepaid ? (
        <PageHead title={PREPAID_META.label} sub={t("tabs.line.loyaltyVouchers")} />
      ) : (
        <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} subPages={businessBar} />
      )}
      {decision ? <CreditDecisionNotice key={decision.lineId} placeId={placeId} decision={decision} t={t} /> : null}
      {/* MESITA-7726: Mesita's decision on a Mesita Capital request, read with its own kind. */}
      {specialDecision ? <CreditDecisionNotice key={specialDecision.lineId} placeId={placeId} decision={specialDecision} t={t} special /> : null}
      {read.isPending ? (
        <>
          <Skeleton style={styles.boneTop} />
          <Skeleton style={styles.bone} />
          <Skeleton style={styles.boneTop} />
        </>
      ) : !read.data ? (
        <ErrorState title={t("offers.loadError")} message={said.message} offline={said.offline} requestId={said.requestId} onRetry={() => void read.refetch()} />
      ) : ended ? (
        <CommerceEnded placeId={placeId} account={ended} timezone={read.data.timezone} onPaid={read.refetch} t={t} lng={lng} />
      ) : (
        <Panel placeId={placeId} data={read.data} onboarding={onboarding} queryKey={key} refetch={async () => {
          const r = await read.refetch();
          return r.isError ? null : (r.data ?? null);
        }} t={t} lng={lng} bidsOn={bidsOn} scrollTo={scrollTo} view={view} onView={openView} aim={aim} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  boneTop: { height: 120, borderRadius: radius["2xl"] },
  bone: { height: 420, borderRadius: radius["2xl"] },
});
