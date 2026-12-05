import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { getPlan, type Plan } from "../hub";

function usedLine(used: number, cap: number): string {
  return used > cap ? `${used} reservations used · limit ${cap}` : `${used} of ${cap} reservations used`;
}

/** Status only (MESITA-5870): the guest's own plan and its perks. No price,
 *  no other plan, no buy button and no word on where a plan is bought: the
 *  App Store and Google Play require their own billing for a digital
 *  subscription, and the app builds neither (Docs › Apps, A2 part 12). */
export function PlanScreen() {
  const query = useQuery({ queryKey: ["plan"], queryFn: ({ signal }) => getPlan(signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState title="Couldn't load your plan." message="Try again." offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const plan = query.data;
  const full = plan.cap > 0 && plan.used >= plan.cap;
  const ratio = plan.cap > 0 ? Math.min(plan.used / plan.cap, 1) : full ? 1 : 0;
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card} accessibilityLabel="This month">
        <View style={styles.row}>
          <Text role="label">{usedLine(plan.used, plan.cap)}</Text>
          {full ? <Text role="caption" tone="danger">Limit reached</Text> : null}
        </View>
        <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: plan.cap, now: Math.min(plan.used, plan.cap) }}>
          <View style={[styles.fillBar, { width: `${ratio * 100}%` }, full && styles.fillFull]} />
        </View>
      </View>
      {/* Free 3, Pro 10 (MESITA-5135); web's plan-perks.ts holds the same numbers. */}
      {plan.name === "Mesita One" ? (
        <PlanRow title="Mesita One" perk="10 reservations per month" soon={["Better prepay rates", "MCP connector"]} />
      ) : (
        <PlanRow title="Free" perk="3 reservations per month" />
      )}
    </ScrollView>
  );
}

function PlanRow({ title, perk, soon }: { title: string; perk: string; soon?: string[] }) {
  return (
    <View style={styles.card} accessibilityLabel={`${title}, your plan`}>
      <View style={styles.words}>
        <Text role="heading">{`${title} · Current`}</Text>
        <Text role="small" tone="muted">{perk}</Text>
        {soon?.map((s) => <Text key={s} role="caption" tone="muted">{`${s} · Soon`}</Text>)}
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
