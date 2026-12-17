import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import type { IconName } from "@/components/icon";
import { PageTabs } from "@/components/page-tabs";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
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

import { HowTab } from "./partners-how";
import { HERE, TabScroll, type TabMode } from "./partners-parts";
import { PayoutsTab, type ListRead } from "./partners-payouts";
import { RedeemedTab } from "./partners-redeemed";
import { CodeCard, SetupTab } from "./partners-setup";

const BANK_WORDS: BankWords = { closed: "mePartners.keptBody", add: "mePartners.bankBody", ready: "mePartners.bankReadyBody", check: "mePartners.bankCheckBody" };

// ME › REFERRALS (MESITA-6341; in steps since MESITA-7142, Pato 2026-12-16:
// "a menu of steps at the top"; it replaces the one page of MESITA-6740). Four
// tabs, in the order a guest lives them:
//
//   How it works   three lines and what a code earns today
//   Setup          the code, which the guest types, and the bank account
//   Redeemed       one Referral ticket for each purchase that used the code
//   Payouts        what they earned by where it stands, and each payout
//
// It opens on How it works until the guest has a code, then on Redeemed.
// A guest who left keeps every tab: what they earned stays owed
// (MESITA-7132). While genesis_partners is off (or turns off mid-session, a
// 404 not_available on a tap or a list) the page says Opening soon, with no
// tabs. PartnersScreen owns the reads; PartnersView draws what it is given.

type Tab = "how" | "setup" | "redeemed" | "payouts";
const TABS = [
  { id: "how", label: "mePartners.tabHow", icon: "info" },
  { id: "setup", label: "mePartners.tabSetup", icon: "tag" },
  { id: "redeemed", label: "mePartners.tabRedeemed", icon: "ticket" },
  { id: "payouts", label: "mePartners.tabPayouts", icon: "landmark" },
] as const satisfies readonly { id: Tab; label: string; icon: IconName }[];

/** Closed (MESITA-7215), an old link to the page lands on Me. */
export function PartnersScreen() {
  return REFERRALS_OPEN ? <PartnersOpen /> : <Redirect href="/me" />;
}

function PartnersOpen() {
  const client = useQueryClient();
  const router = useRouter();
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
      onOpen={(id) => router.push({ pathname: "/tickets/referral", params: { id } })}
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
  onOpen,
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
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const isOff = off || standing?.on === false;
  const live = !isOff && standing?.on ? standing.standing : null;
  const loading = !isOff && !standing && !standingFailed;
  const mode: TabMode = isOff ? "off" : live ? "on" : "error";

  const testMode =
    !isOff && ((purchases.data?.kind === "ready" && purchases.data.data.testMode) || (payouts.data?.kind === "ready" && payouts.data.data.testMode));
  const [chosen, setTab] = useState<Tab | null>(null);
  // Waits for the standing, so the page never opens on one tab and jumps.
  const tab: Tab = chosen ?? (live && (live.code || live.deactivated) ? "redeemed" : "how");
  const hasCode = live?.code?.status === "active";

  return (
    <View style={styles.page} testID="partners-page">
      {testMode ? (
        <View style={styles.test}>
          <Text role="status" tone="testBannerInk">{t("mePartners.testMode")}</Text>
        </View>
      ) : null}
      {live ? (
        <>
          <PageTabs tabs={TABS.map((row) => ({ ...row, label: t(row.label) }))} on={tab} onPick={setTab} />
          <TabScroll shown={tab === "how"} refreshing={refreshing} onRefresh={onRefresh} testID="partners-how">
            <HowTab
              earns={live.earns}
              action={live.deactivated ? null : { label: t(hasCode ? "mePartners.seeCode" : "mePartners.setupCta"), onPress: () => setTab("setup") }}
            />
          </TabScroll>
          <TabScroll shown={tab === "setup"} refreshing={refreshing} onRefresh={onRefresh} testID="partners-setup">
            {live.deactivated ? <SetupTab mode={mode} standing={live} onRetry={onRefresh} /> : <CodeCard code={live.code} onChanged={onReload} onOff={onOff} />}
            <BankAccountCard
              account={{ open: live.payoutsOpen, added: live.bankAdded, ready: live.bankReady }}
              here={HERE}
              words={BANK_WORDS}
              onReturn={onReload}
            />
          </TabScroll>
          <TabScroll shown={tab === "redeemed"} bare refreshing={refreshing} onRefresh={onRefresh} testID="partners-redeemed">
            <RedeemedTab standing={live} purchases={purchases} onReload={onReload} onSetup={() => setTab("setup")} onOpen={onOpen} />
          </TabScroll>
          <TabScroll shown={tab === "payouts"} refreshing={refreshing} onRefresh={onRefresh} testID="partners-payouts">
            <PayoutsTab standing={live} payouts={payouts} onReload={onReload} />
          </TabScroll>
        </>
      ) : (
        <TabScroll shown refreshing={refreshing} onRefresh={onRefresh} testID="partners-body">
          {loading ? (
            <View testID="partners-loading" accessibilityLabel={t("mePartners.loading")}>
              <Skeleton style={styles.bone} />
            </View>
          ) : (
            <>
              {mode === "off" ? <HowTab earns={[]} action={null} /> : null}
              <SetupTab mode={mode} standing={live} onRetry={onRefresh} />
            </>
          )}
        </TabScroll>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  test: { backgroundColor: colors.testBanner, paddingHorizontal: space.lg, paddingVertical: space.sm },
  bone: { height: 160, borderRadius: radius["2xl"] },
});
