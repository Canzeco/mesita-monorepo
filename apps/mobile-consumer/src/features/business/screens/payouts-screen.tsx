import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { StatusBox, type StatusTone } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { OlderButton } from "@/components/older-button";
import { Skeleton } from "@/components/skeleton";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { colors, disabledOpacity, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { getPayouts, listMonitor, openPaymentDashboard, paymentsState, type Payout } from "../monitor/api";
import { count, day, money, moneyLines, monitorHref, payoutStatus, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";

/** Payouts are not tickets: the word is payoutStatus's, only the box is coloured. */
const PAYOUT_TONE: Record<string, StatusTone> = { paid: "green", in_transit: "blue", pending: "amber", failed: "red", canceled: "grey" };

function arrival(p: Payout, t: BusinessT, lng: string): string | null {
  if (!p.arrival_date) return null;
  return t(p.status === "paid" ? "payouts.arrived" : "payouts.arrives", { date: day(p.arrival_date, "UTC", lng) });
}

function Bank({ size }: { size: number }) {
  return (
    <View style={[styles.bank, { width: size, height: size, borderRadius: size / 2 }]}>
      <Icon name="landmark" size={size / 2} color={colors.muted} />
    </View>
  );
}

/** MONITOR › PAYOUTS (web PayoutsPage + Payouts): money Stripe sends to
 *  the place's bank. The payments list is the door (an editor gets the
 *  owner-only card) and gives the place's timezone. */
export function PayoutsScreen({ placeId }: { placeId: string }) {
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const door = useQuery({ queryKey: ["business", "monitor", "payments", guestId, placeId, null, null, "door"], queryFn: () => listMonitor(placeId, "payments", { id: null, customer: null }) });
  const stripe = useQuery({ queryKey: ["business", "payments-state", guestId, placeId], queryFn: () => paymentsState(placeId) });
  const list = useInfiniteQuery({
    queryKey: ["business", "payouts", guestId, placeId],
    queryFn: ({ pageParam }) => getPayouts(placeId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.state === "ok" ? (last.next ?? undefined) : undefined),
    enabled: door.isSuccess,
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => (p.state === "ok" ? p.payouts : [])) ?? [];
  const open = openId ? rows.find((p) => p.id === openId) : undefined;
  const tz = door.data?.timezone ?? "America/Mexico_City";
  const hasAccount = stripe.data ? stripe.data.hasAccount : false;
  const off = stripe.data ? !stripe.data.takesCards : false;
  const toPayments = () => router.push(monitorHref(placeId, "payments") as Href);

  async function openStripe() {
    setOpening(true);
    setOpenError(null);
    try {
      await WebBrowser.openBrowserAsync(await openPaymentDashboard(placeId));
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : String(e));
    } finally {
      setOpening(false);
    }
  }

  const action = hasAccount ? (
    <View style={styles.actionCol}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: opening, disabled: opening }}
        disabled={opening}
        onPress={() => void openStripe()}
        style={({ pressed }) => [styles.stripe, (pressed || opening) && styles.dim]}
      >
        <Text role="button" style={styles.onStripe}>
          {opening ? "Opening…" : "Open Stripe"}
        </Text>
        <Icon name="square-arrow-out-up-right" size={16} color={colors.onBusiness} />
      </Pressable>
      {openError ? (
        <Text role="caption" tone="danger" accessibilityRole="alert">
          {openError}
        </Text>
      ) : null}
    </View>
  ) : undefined;

  return (
    <MonitorPage
      tab="payouts"
      t={t}
      action={action}
      pending={door.isPending || stripe.isPending}
      error={door.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => {
        void door.refetch();
        void stripe.refetch();
        void list.refetch();
      }}
    >
      {off && !hasAccount ? (
        <MonitorCard>
          <View style={styles.offFrame}>
            <Text role="label" style={styles.center}>
              {t("monitor.offStripe")}
            </Text>
            <Pressable accessibilityRole="button" onPress={toPayments} style={({ pressed }) => [styles.business, pressed && styles.dim]}>
              <Icon name="tag" size={16} color={colors.onBusiness} />
              <Text role="button" style={styles.onStripe}>
                Turn on in Payments
              </Text>
            </Pressable>
          </View>
        </MonitorCard>
      ) : door.isSuccess ? (
        <>
          {off ? (
            <Text role="small" tone="muted">
              {t("monitor.offStripe")}.{" "}
              <Text role="small" style={styles.link} onPress={toPayments} accessibilityRole="link">
                Turn on in Payments
              </Text>
            </Text>
          ) : null}
          {first?.state === "ok" && first.analytics ? (
            <StatGrid
              stats={[
                { label: "Available", value: moneyLines(first.analytics.available), wide: true },
                { label: "Pending", value: moneyLines(first.analytics.pending), wide: true },
                { label: "On the way", value: moneyLines(first.analytics.in_transit), wide: true },
                { label: "Paid out", value: moneyLines(first.analytics.paid), wide: true },
                { label: "Payouts", value: count(first.analytics.payouts) },
                { label: "Failed", value: count(first.analytics.failed) },
                { label: "Last 7 days", value: moneyLines(first.analytics.paid7d), wide: true },
                { label: "Last 30 days", value: moneyLines(first.analytics.paid30d), wide: true },
              ]}
            />
          ) : null}
          <MonitorCard>
            {list.isPending ? (
              <View accessibilityLabel="Loading payouts">
                {[0, 1, 2].map((i) => (
                  <View key={i} style={[styles.row, i > 0 && styles.divider]}>
                    <Skeleton style={styles.boneFace} />
                    <View style={styles.flex}>
                      <Skeleton style={styles.boneLine} />
                      <Skeleton style={styles.boneShort} />
                    </View>
                  </View>
                ))}
              </View>
            ) : (list.isError && !list.isFetchNextPageError) || first?.state === "stripe_error" ? (
              <View style={styles.pad}>
                <ErrorState title={t("payouts.failed")} message={list.error?.message ?? t("payouts.stripeError")} onRetry={() => void list.refetch()} />
              </View>
            ) : first?.state === "no_account" ? (
              <View style={styles.offFrame}>
                <Bank size={44} />
                <Text role="small" tone="muted" style={styles.center}>
                  {t("payouts.noAccount")}
                </Text>
                <Pressable accessibilityRole="button" onPress={toPayments} style={({ pressed }) => [styles.business, pressed && styles.dim]}>
                  <Text role="button" style={styles.onStripe}>
                    Payments
                  </Text>
                </Pressable>
              </View>
            ) : rows.length === 0 ? (
              <MonitorEmpty text={t("payouts.empty")} />
            ) : (
              rows.map((p, i) => <PayoutItem key={p.id} p={p} first={i === 0} t={t} lng={lng} onOpen={() => setOpenId(p.id)} />)
            )}
            {list.hasNextPage || list.isFetchNextPageError ? (
              <OlderButton loading={list.isFetchingNextPage} error={list.isFetchNextPageError ? t("payouts.stripeError") : null} onPress={() => void list.fetchNextPage()} />
            ) : null}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={() => setOpenId(null)}
          face={<Bank size={40} />}
          title={open.bank ?? t("payouts.yourBank")}
          sub={arrival(open, t, lng) ?? undefined}
          figure={money(open.amount_cents, open.currency)}
          struck={open.status === "failed"}
          lines={[
            { label: "Status", value: payoutStatus(open.status) },
            ...(open.created ? [{ label: "Started", value: when(open.created, tz, lng) }] : []),
            ...(open.arrival_date ? [{ label: open.status === "paid" ? "Arrived" : "Arrives", value: day(open.arrival_date, "UTC", lng) }] : []),
            ...(open.failure_message ? [{ label: "Why", value: open.failure_message }] : []),
          ]}
          id={open.id}
        />
      ) : null}
    </MonitorPage>
  );
}

function PayoutItem({ p, first, t, lng, onOpen }: { p: Payout; first: boolean; t: BusinessT; lng: string; onOpen: () => void }) {
  const at = arrival(p, t, lng);
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.row, !first && styles.divider, pressed && styles.pressed]}>
      <Bank size={32} />
      <View style={styles.flex}>
        <Text role="label" numberOfLines={1}>
          {p.bank ?? t("payouts.yourBank")}
        </Text>
        <View style={styles.stateLine}>
          <StatusBox status={{ label: payoutStatus(p.status), tone: PAYOUT_TONE[p.status] ?? "grey" }} />
          {at ? (
            <Text role="caption" tone="muted">
              {at}
            </Text>
          ) : null}
        </View>
        {p.failure_message ? (
          <Text role="caption" tone="danger">
            {p.failure_message}
          </Text>
        ) : null}
      </View>
      <Text role="label" tone={p.status === "failed" ? "muted" : "ink"} style={[styles.num, p.status === "failed" && styles.struck]}>
        {money(p.amount_cents, p.currency)}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bank: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  actionCol: { alignItems: "flex-end", gap: space.xs },
  stripe: { height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.stripe },
  business: { height: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: 20, borderRadius: radius.full, backgroundColor: colors.business },
  onStripe: { color: colors.onBusiness },
  dim: { opacity: disabledOpacity },
  offFrame: { alignItems: "center", gap: space.md, paddingHorizontal: space.xl, paddingVertical: 48 },
  center: { textAlign: "center" },
  link: { color: colors.ink, textDecorationLine: "underline" },
  pad: { padding: space.lg },
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  flex: { flex: 1, minWidth: 0, gap: space.xs },
  stateLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  num: { fontVariant: ["tabular-nums"] },
  struck: { textDecorationLine: "line-through" },
  boneFace: { width: 32, height: 32, borderRadius: 16 },
  boneLine: { height: 16, width: 128, borderRadius: radius.md },
  boneShort: { height: 12, width: 96, borderRadius: radius.md },
});
