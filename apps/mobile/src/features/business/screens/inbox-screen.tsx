import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { clockLabel } from "@/features/pay";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, radius, space, weight } from "@/theme";

import { TAB_META, placeHref } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessT } from "../access/words";
import { BIDS_BADGE_POLL_MS, guestName, secondsLeftNow, useLiveBids } from "../bids/api";
import { PageHead } from "../components/page-head";
import { getPayouts } from "../monitor/api";
import { getPayments } from "../payments/api";
import { onboardSteps, placeOnboarded } from "../payments/onboarding";

// INBOX (MESITA-6735, the web's inbox/page.tsx from MESITA-6731; Pato
// 2026-12-11: "Home sends what matters; don't put stupid things there"). The
// first menu row and where a place opens. Only what needs the owner now, most
// urgent first:
//
//   1 Live bids     the biggest thing on the page: each live bid, what the
//                   place receives, the credit it owes, the time left, and one
//                   wine button to Bids' Accept. Bids flag only.
//   2 Payments      while the place is not onboarded: the step now, one
//                   button to Payments (the steps live there).
//   3 Payouts       the last three payouts Stripe lists, linking Payouts.
//
// Never here: Gifts, Visits, Vouchers, Views, Customers (Analytics has them).
// Nothing pending reads one quiet line. Every figure is the server's. The
// words are English, as on the web.

const STEPS = ["stripe", "account", "line"] as const;
const STEP_TITLE = { stripe: "Connect Stripe", account: "Sign the Credit Account", line: "Request a credit line" } as const;
const money = (cents: number, currency: string) => moneyLabel(cents, currency.toUpperCase());

/** "11 Dec": a payout's day (Stripe's dates are UTC). */
function day(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** The clock moves every second between the 30 s reads. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export function InboxScreen({ placeId }: { placeId: string }) {
  const router = useRouter();
  const { guestId } = useSession();
  const flags = useBusinessIdentity().data?.flags;
  const t = useBusinessT(flags?.business_language === true);
  const bidsOn = flags?.bids === true;
  const go = (href: string) => router.replace(href as Href);

  const frame = useFramePlace(placeId);
  const onboarding = frame.data?.onboarding ?? null;
  const settingUp = onboarding !== null && !placeOnboarded(onboarding);
  // The credit lines only matter while the place sets up (a pending or rejected request is the line step's state).
  const payments = useQuery({
    queryKey: ["business", "payments", guestId, placeId, "en"],
    queryFn: ({ signal }) => getPayments(placeId, "en", signal),
    enabled: settingUp,
  });
  const bids = useLiveBids(placeId, { enabled: bidsOn, intervalMs: BIDS_BADGE_POLL_MS, needFocus: true });
  const payouts = useQuery({ queryKey: ["business", "payouts", "inbox", guestId, placeId], queryFn: () => getPayouts(placeId) });

  const live = bids.data?.live ?? [];
  const now = useNow(live.length > 0);
  const setup = settingUp && onboarding ? onboardSteps(onboarding, payments.data?.lines ?? []) : null;
  const stepNow = setup ? (STEPS.find((k) => setup[k] !== "done") ?? null) : null;
  const stepN = stepNow ? STEPS.indexOf(stepNow) + 1 : null;
  const recent = payouts.data?.state === "ok" ? payouts.data.payouts.slice(0, 3) : [];
  const loading = frame.isPending || payouts.isPending || (bidsOn && bids.isPending);
  const nothing = !loading && live.length === 0 && !stepNow && recent.length === 0;
  const refreshing = frame.isRefetching || payouts.isRefetching || bids.isRefetching;
  const refresh = () => {
    void frame.refetch();
    void payouts.refetch();
    if (bidsOn) void bids.refetch();
    if (settingUp) void payments.refetch();
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <PageHead title={TAB_META.inbox.label} sub={t(`tabs.${TAB_META.inbox.line}`)} />

      {live.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.headRow}>
            <Icon name="hand-coins" size={24} color={colors.inboxWine} />
            <Text role="heading" style={styles.flex}>
              {live.length === 1 ? "A guest is bidding for your place" : `${live.length} guests are bidding for your place`}
            </Text>
          </View>
          {live.map((b) => {
            const left = Math.max(0, Math.floor(secondsLeftNow(b, bids.data?.readAt ?? now, now)));
            return (
              <View key={b.id} style={styles.bid}>
                <View style={styles.words}>
                  <Text role="caption" style={styles.wine}>
                    LIVE · {clockLabel(left)} LEFT
                  </Text>
                  <Text role="heading" numberOfLines={1}>
                    {guestName(b.guest)}
                  </Text>
                </View>
                <View style={styles.figures}>
                  <Figure label="You receive" value={money(b.amount_cents, b.currency)} tone="statusGreenInk" />
                  <Figure label="Credit you owe" value={money(b.credit_cents, b.currency)} tone="danger" />
                </View>
                <Button label="Accept or pass" icon="arrow-right" onPress={() => go(`${placeHref(placeId, "bids")}?open=${encodeURIComponent(b.id)}`)} />
              </View>
            );
          })}
        </View>
      ) : null}

      {stepNow && stepN ? (
        <View style={styles.card}>
          <View style={styles.words}>
            <Text role="caption" style={styles.wine}>
              SET UP PAYMENTS · STEP {stepN} OF 3
            </Text>
            <Text role="strong">{STEP_TITLE[stepNow]}</Text>
            <Text role="small" tone="muted">
              Then guests can pay you, buy vouchers and bid for your place.
            </Text>
          </View>
          <Button label={STEP_TITLE[stepNow]} icon="tag" onPress={() => go(placeHref(placeId, "payments"))} />
        </View>
      ) : null}

      {recent.length > 0 ? (
        <View style={[styles.card, styles.flush]}>
          <View style={styles.cardHead}>
            <View style={styles.headRow}>
              <Icon name="landmark" size={20} color={colors.ink} />
              <Text role="strong">Payouts</Text>
            </View>
            <Pressable accessibilityRole="link" accessibilityLabel="See all payouts" hitSlop={8} onPress={() => go(placeHref(placeId, "payouts"))}>
              <Text role="small" tone="muted">
                See all
              </Text>
            </Pressable>
          </View>
          {recent.map((p) => (
            <View key={p.id} style={styles.payout}>
              <Text role="small" tone="muted" numberOfLines={1} style={styles.flex}>
                {day(p.arrival_date ?? p.created)}
                {p.bank ? ` · ${p.bank}` : ""}
              </Text>
              <Text role="small" tone="muted">
                {p.status.replace(/_/g, " ")}
              </Text>
              <Text role="label" style={styles.num}>
                {money(p.amount_cents, p.currency)}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {loading ? <Skeleton style={styles.bone} /> : null}
      {nothing ? (
        <Text role="body" tone="muted">
          Nothing needs you right now.
        </Text>
      ) : null}
    </ScrollView>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone: "statusGreenInk" | "danger" }) {
  return (
    <View style={styles.figure}>
      <Text role="caption" tone="muted">
        {label}
      </Text>
      <Text role="heading" tone={tone} style={styles.num}>
        {value}
      </Text>
    </View>
  );
}

/** The one wine button (the web's 48px pill). */
function Button({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
      <Text role="button" style={styles.onWine}>
        {label}
      </Text>
      <Icon name={icon} size={18} color={colors.onInk} strokeWidth={2.5} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  section: { gap: space.md },
  headRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  flex: { flex: 1, minWidth: 0 },
  bid: { gap: space.lg, padding: 20, borderRadius: 20, borderWidth: 2, borderColor: colors.inboxWine, backgroundColor: colors.paper },
  words: { gap: 4 },
  wine: { color: colors.inboxWine, fontWeight: weight.bold },
  figures: { flexDirection: "row", gap: space.xl },
  figure: { gap: 2 },
  num: { fontVariant: ["tabular-nums"] },
  card: { gap: space.lg, padding: 20, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  flush: { gap: 0, padding: 0, overflow: "hidden" },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: space.lg },
  payout: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  button: { height: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.xl, borderRadius: radius.full, backgroundColor: colors.inboxWine },
  onWine: { color: colors.onInk },
  pressed: { opacity: 0.85 },
  bone: { height: 140, borderRadius: radius["2xl"] },
});
