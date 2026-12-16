import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import {
  listPartnerPayouts,
  listPartnerPurchases,
  PARTNER_PAYOUTS_KEY,
  PARTNER_PURCHASES_KEY,
  PARTNER_STANDING_KEY,
  usePartnerStanding,
  type PartnerAnswer,
  type PartnerPayouts,
  type PartnerPurchases,
} from "../partners";

import { BankAccountCard, type BankWords } from "../components/bank-account-card";

import { HERE, TabScroll, type TabMode } from "./partners-parts";
import { PayoutsTab, type ListRead } from "./partners-payouts";
import { CodeCard, SetupTab } from "./partners-setup";

const BANK_WORDS: BankWords = { closed: "mePartners.keptBody", add: "mePartners.bankBody", ready: "mePartners.bankReadyBody", check: "mePartners.bankCheckBody" };

// ME › REFERRALS (MESITA-6341; one page since MESITA-6740, Pato
// 2026-12-11: "too complex … no one will onboard"). No tabs:
//
//   how it works, in one line, saying it works best for influencers
//   your code: the guest types their own, 3 to 6 letters; Copy, Share
//   bank account: only once a place paid with the code, or once one was
//     added; while bank payouts are closed it says the money is kept
//   what you earned and each payout: only once there is something
//
// A guest who left keeps the last two: what they earned stays owed
// (MESITA-7132). Only what a tab holds follows the guest. While genesis_partners is off (or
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

  /** A code was made, the guest left, or Stripe's form closed: read again. */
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

  const testMode =
    !isOff && ((purchases.data?.kind === "ready" && purchases.data.data.testMode) || (payouts.data?.kind === "ready" && payouts.data.data.testMode));
  // MESITA-6740: the money shows only once a place paid with the code, the
  // bank account then or once the guest already added one.
  const earned = !!live && (live.totals.length > 0 || (purchases.data?.kind === "ready" && purchases.data.data.purchases.length > 0));
  const askBank = !!live && (earned || live.bankAdded);

  return (
    <View style={styles.page}>
      {testMode ? (
        <View style={styles.test}>
          <Text role="status" tone="testBannerInk">{t("mePartners.testMode")}</Text>
        </View>
      ) : null}
      <TabScroll shown refreshing={refreshing} onRefresh={onRefresh} testID="partners-page">
        <Text role="small" tone="muted">{t("mePartners.intro")}</Text>
        {loading ? (
          <View testID="partners-loading">
            <Skeleton style={styles.bone} />
          </View>
        ) : mode === "on" && live ? (
          <>
            {live.deactivated ? <SetupTab mode={mode} standing={live} onRetry={onRefresh} /> : <CodeCard code={live.code} onChanged={onReload} onOff={onOff} />}
            {askBank ? (
              <BankAccountCard
                account={{ open: live.payoutsOpen, added: live.bankAdded, ready: live.bankReady }}
                here={HERE}
                words={BANK_WORDS}
                onReturn={onReload}
              />
            ) : null}
            {earned ? <PayoutsTab standing={live} purchases={purchases} payouts={payouts} onReload={onReload} /> : null}
          </>
        ) : (
          <SetupTab mode={mode} standing={live} onRetry={onRefresh} />
        )}
      </TabScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  test: { backgroundColor: colors.testBanner, paddingHorizontal: space.lg, paddingVertical: space.sm },
  bone: { height: 160, borderRadius: radius["2xl"] },
});
