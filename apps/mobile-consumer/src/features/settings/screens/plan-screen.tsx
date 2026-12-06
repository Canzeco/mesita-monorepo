import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { getPlan, type Plan } from "../hub";
import { useT } from "@/lib/i18n/useT";
import i18n from "@/lib/i18n/config";

function usedLine(used: number, cap: number): string {
  return i18n.t(used > cap ? "me.plan.usedOver" : "me.plan.used", { used, cap });
}

/** Status only (MESITA-5870): the guest's own plan and its perks. No price,
 *  no other plan, no buy button and no word on where a plan is bought: the
 *  App Store and Google Play require their own billing for a digital
 *  subscription, and the app builds neither (Docs › Apps, A2 part 12). */
export function PlanScreen() {
  const t = useT();
  const query = useQuery({ queryKey: ["plan"], queryFn: ({ signal }) => getPlan(signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState title={t("me.plan.loadFailed")} message={t("bookings.calendar.tryAgainLine")} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const plan = query.data;
  const full = plan.cap > 0 && plan.used >= plan.cap;
  const ratio = plan.cap > 0 ? Math.min(plan.used / plan.cap, 1) : full ? 1 : 0;
  const perk = plan.cap > 0 ? t("me.plan.reservationsPerMonth", { count: plan.cap }) : null;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text role="label">{usedLine(plan.used, plan.cap)}</Text>
          {full ? <Text role="caption" tone="danger">{t("me.plan.reachedLabel")}</Text> : null}
        </View>
        <View style={styles.track} accessible accessibilityRole="progressbar" accessibilityLabel={t("me.plan.thisMonthLabel")} accessibilityValue={{ min: 0, max: plan.cap, now: Math.min(plan.used, plan.cap) }}>
          <View style={[styles.fillBar, { width: `${ratio * 100}%` }, full && styles.fillFull]} />
        </View>
      </View>
      {/* The perk is the server's cap for the guest's own plan (MESITA-5135's
          numbers live in Admin, not here); no cap read, no perk line. */}
      {plan.name === "Mesita One" ? (
        <PlanRow title="Mesita One" perk={perk} soon={[t("me.plan.soon.prepay"), t("me.plan.soon.mcp")]} />
      ) : (
        <PlanRow title="Free" perk={perk} />
      )}
    </ScrollView>
  );
}

function PlanRow({ title, perk, soon }: { title: string; perk: string | null; soon?: string[] }) {
  const t = useT();
  return (
    <View style={styles.card}>
      <View style={styles.words}>
        <Text role="heading" accessibilityRole="header" accessibilityLabel={t("me.plan.yourPlan", { title })}>{t("me.plan.current", { title })}</Text>
        {perk ? <Text role="small" tone="muted">{perk}</Text> : null}
        {soon?.map((s) => <Text key={s} role="caption" tone="muted">{t("me.plan.soonLine", { perk: s })}</Text>)}
      </View>
    </View>
  );
}

export type { Plan };

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { padding: space.lg, gap: space.md },
  card: { padding: space.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radius["2xl"], backgroundColor: colors.paper, gap: space.sm },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  words: { flex: 1, gap: 2 },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: "hidden" },
  fillBar: { height: 6, backgroundColor: colors.ink },
  fillFull: { backgroundColor: colors.danger },
});
