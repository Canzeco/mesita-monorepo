import { useQuery } from "@tanstack/react-query";
import { useRef, type ComponentRef } from "react";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { useSession } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, radius, space } from "@/theme";

import { TAB_META } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { CommerceEnded, TerminateCommerce } from "../payments/commerce-end";
import { CreditDecisionNotice } from "../payments/credit-box";
import { Panel } from "../payments/payments-panel";
import { getPayments } from "../payments/api";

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

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  boneTop: { height: 120, borderRadius: radius["2xl"] },
  bone: { height: 420, borderRadius: radius["2xl"] },
});
