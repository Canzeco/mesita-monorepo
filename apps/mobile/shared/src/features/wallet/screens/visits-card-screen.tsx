import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { PageLoading } from "@/components/page-loading";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { visitsCardQuery } from "../stamps";

/** How often the open page reads its count again: the staff's scan shows. */
const READ_MS = 4_000;

/** COUNT MY VISIT, USE MY REWARD (Mesita Mini, MESITA-8063): the guest's visits
 *  card as a QR the staff scans, the same one rewards.mesita.ai shows. The
 *  staff's scan counts the visit or gives the reward; this page never does. */
export function VisitsCardScreen({ placeId, onBack }: { placeId: string; onBack: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const read = useQuery({ ...visitsCardQuery(placeId), refetchInterval: focused ? READ_MS : false });
  const card = read.data;
  const title = t(card?.full ? "pay.mini.useReward" : "pay.mini.countVisit");
  return (
    <View style={styles.page}>
      <TaskHeader title={title} back={onBack} />
      {read.isPending ? (
        <PageLoading />
      ) : card === undefined ? (
        <ErrorState title={t("pay.mini.visitsFailed")} message={t("pay.checkConnection")} offline={read.error instanceof EdgeError && read.error.kind === "network"} onRetry={() => void read.refetch()} />
      ) : !card || !card.url ? (
        <EmptyState icon="qr" title={t("pay.mini.noVisits")} message={card?.paused ? t("pay.stamps.paused") : undefined} />
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}>
          <View accessible accessibilityRole="image" accessibilityLabel={t("pay.mini.visitsQr")} style={styles.code}>
            <QRCode value={card.url} size={240} color={colors.ink} backgroundColor={colors.paper} />
          </View>
          <Text role="boxTitle" style={styles.centered} accessibilityLiveRegion="polite">{card.full ? t("pay.stamps.full") : t("pay.stamps.count", { filled: card.filled, total: card.total })}</Text>
          {card.reward ? <Text role="body" style={styles.centered}>{card.reward}</Text> : null}
          <Text role="small" tone="muted" style={styles.centered}>{t("pay.mini.showStaff")}</Text>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xl },
  code: { padding: space.lg, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  centered: { textAlign: "center" },
});
