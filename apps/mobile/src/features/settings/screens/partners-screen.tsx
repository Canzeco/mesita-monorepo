import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { SegmentedBar } from "@/components/segmented-bar";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import {
  firstTab,
  listPartnerPayouts,
  listPartnerPurchases,
  PARTNER_PAYOUTS_KEY,
  PARTNER_PURCHASES_KEY,
  PARTNER_STANDING_KEY,
  usePartnerStanding,
  type PartnerAnswer,
  type PartnerPayouts,
  type PartnerPurchases,
  type PartnerTab,
} from "../partners";

import { ExplainTab } from "./partners-explain";
import { parts, TabScroll, type TabMode } from "./partners-parts";
import { PayoutsTab, type ListRead } from "./partners-payouts";
import { SetupTab } from "./partners-setup";

// ME › REFERRALS (MESITA-6341): three tabs that never move.
//
//   [ Explanation ][ Setup ][ Payouts ]
//   what it is      ① code   what you earned
//                   ② Stripe each purchase, each payout
//
// Only what a tab holds follows the guest. While genesis_partners is off (or
// turns off mid-session, a 404 not_available on a tap or a list) every tab
// shows its Opening soon state, with nothing to tap. PartnersScreen owns the
// reads; PartnersView draws what it is given.

export function PartnersScreen() {
  const client = useQueryClient();
  const standing = usePartnerStanding(true);
  // The program switched off mid-session (a 404 not_available on a tap).
  const [off, setOff] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // An off program fires no list read.
  const on = standing.data?.on === true && !off;
  const purchases = useQuery({ queryKey: PARTNER_PURCHASES_KEY, queryFn: ({ signal }) => listPartnerPurchases(signal), enabled: on });
  const payouts = useQuery({ queryKey: PARTNER_PAYOUTS_KEY, queryFn: ({ signal }) => listPartnerPayouts(signal), enabled: on });

  /** A code was made, the guest left, or Stripe's setup closed: read again. */
  const reload = () =>
    Promise.allSettled([
      client.invalidateQueries({ queryKey: PARTNER_STANDING_KEY }),
      client.invalidateQueries({ queryKey: PARTNER_PURCHASES_KEY }),
      client.invalidateQueries({ queryKey: PARTNER_PAYOUTS_KEY }),
    ]);

  /** The pull: forget an off seen mid-session, then read everything again. */
  const refresh = () => {
    setOff(false);
    setRefreshing(true);
    void reload().then(() => setRefreshing(false));
  };

  // A list's cached off from an earlier visit counts only once its re-read
  // settles, so it cannot flash every tab to Opening soon.
  const listOff = (purchases.data?.kind === "off" && !purchases.isFetching) || (payouts.data?.kind === "off" && !payouts.isFetching);

  return (
    <PartnersView
      standing={standing.data}
      standingFailed={standing.isError}
      purchases={{ data: purchases.data, failed: purchases.isError }}
      payouts={{ data: payouts.data, failed: payouts.isError }}
      off={off || listOff}
      refreshing={refreshing}
      onRefresh={refresh}
      onReload={() => void reload()}
      onOff={() => setOff(true)}
    />
  );
}

export function PartnersView({
  standing,
  standingFailed,
  purchases,
  payouts,
  off,
  refreshing,
  onRefresh,
  onReload,
  onOff,
}: {
  /** consumer-partner-get's answer; undefined until it arrives. */
  standing: PartnerAnswer | undefined;
  standingFailed: boolean;
  purchases: ListRead<PartnerPurchases>;
  payouts: ListRead<PartnerPayouts>;
  /** Off by a tap or by a list's answer, whatever the standing said. */
  off: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onReload: () => void;
  onOff: () => void;
}) {
  const t = useT();
  const isOff = off || standing?.on === false;
  const live = !isOff && standing?.on ? standing.standing : null;
  const loading = !isOff && !standing && !standingFailed;
  const mode: TabMode = isOff ? "off" : live ? "on" : "error";

  // The tab is a latch: the first answer that is on picks it, then only taps
  // move it (set during render, never in an effect). Off or failed show
  // Explanation without using the latch up.
  const [picked, setPicked] = useState<PartnerTab | null>(null);
  if (picked === null && live) setPicked(firstTab(live));
  const tab: PartnerTab | null = picked ?? (live ? firstTab(live) : loading ? null : "explain");

  const testMode =
    !isOff && ((purchases.data?.kind === "ready" && purchases.data.data.testMode) || (payouts.data?.kind === "ready" && payouts.data.data.testMode));
  const bought = purchases.data?.kind === "ready" ? purchases.data.data.purchases : null;
  const scroll = { refreshing, onRefresh };

  return (
    <View style={styles.page}>
      {testMode ? (
        <View style={styles.test}>
          <Text role="status" tone="testBannerInk">{t("mePartners.testMode")}</Text>
        </View>
      ) : null}
      <SegmentedBar
        segments={[
          { key: "explain", label: t("mePartners.tabExplain") },
          { key: "setup", label: t("mePartners.tabSetup") },
          { key: "payouts", label: t("mePartners.tabPayouts") },
        ]}
        value={tab}
        onPick={setPicked}
      />
      {tab === null ? (
        <View style={parts.content} testID="partners-loading">
          <Skeleton style={styles.bone} />
          <Skeleton style={styles.bone} />
        </View>
      ) : (
        <>
          <TabScroll shown={tab === "explain"} testID="partners-tab-explain" {...scroll}>
            <ExplainTab mode={mode} standing={live} onRetry={onRefresh} onSetup={() => setPicked("setup")} />
          </TabScroll>
          <TabScroll shown={tab === "setup"} testID="partners-tab-setup" {...scroll}>
            <SetupTab
              mode={mode}
              standing={live}
              purchases={bought}
              onRetry={onRefresh}
              onReload={onReload}
              onOff={onOff}
              onPayouts={() => setPicked("payouts")}
            />
          </TabScroll>
          <TabScroll shown={tab === "payouts"} testID="partners-tab-payouts" {...scroll}>
            <PayoutsTab
              mode={mode}
              standing={live}
              purchases={purchases}
              payouts={payouts}
              onRetry={onRefresh}
              onReload={onReload}
              onSetup={() => setPicked("setup")}
            />
          </TabScroll>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  test: { backgroundColor: colors.testBanner, paddingHorizontal: space.lg, paddingVertical: space.sm },
  bone: { height: 160, borderRadius: radius["2xl"] },
});
