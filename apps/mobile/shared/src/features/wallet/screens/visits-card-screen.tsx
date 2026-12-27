import { useQuery } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { useEffect } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { PageLoading } from "@/components/page-loading";
import { QrCode } from "@/components/qr-code";
import { RewardPicture } from "@/components/reward-picture";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { LastUpdated, notRefreshed } from "../components/last-updated";
import { stampsQuery, visitsCardQuery } from "../stamps";

/** How often the open page reads its count again: the staff's scan shows. */
const READ_MS = 4_000;

/** COUNT MY VISIT, USE MY REWARD (Mesita Mini, MESITA-8063): the guest's visits
 *  card as a QR the staff scans, the same one rewards.mesita.ai shows. The
 *  staff's scan counts the visit or gives the reward; this page never does. */
export function VisitsCardScreen({ placeId, onBack }: { placeId: string; onBack: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const read = useQuery(visitsCardQuery(placeId));
  // The count alone is what the open page asks for again and again.
  const light = useQuery({ ...stampsQuery(placeId), refetchInterval: focused ? READ_MS : false });
  const newer = read.data !== undefined && light.data !== undefined && light.dataUpdatedAt > read.dataUpdatedAt;
  const card = newer && !light.data ? null : read.data;
  const stamps = newer && light.data ? light.data : card;
  // Paused or full changed: the card itself, with its QR, is read again.
  const changed = !!card && !!stamps && (card.full !== stamps.full || card.paused !== stamps.paused);
  const { refetch } = read;
  useEffect(() => {
    if (changed) void refetch();
  }, [changed, light.dataUpdatedAt, refetch]);
  const title = t(stamps?.full ? "pay.mini.useReward" : "pay.mini.countVisit");
  return (
    <View style={styles.page}>
      <TaskHeader title={title} back={onBack} />
      {card === undefined && notRefreshed(read) ? (
        <ErrorState title={t("pay.mini.visitsFailed")} message={t("pay.checkConnection")} offline={read.fetchStatus === "paused" || (read.error instanceof EdgeError && read.error.kind === "network")} onRetry={() => void read.refetch()} />
      ) : card === undefined ? (
        <PageLoading />
      ) : !card || !stamps ? (
        <EmptyState icon="qr" title={t("pay.mini.noVisits")} />
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}>
          <Text role="boxTitle" numberOfLines={1}>{card.name ?? t("pay.label.aMesitaPlace")}</Text>
          <RewardPicture photo={card.photo} total={stamps.total} filled={stamps.filled} label={t("pay.mini.visitsPicture")} />
          {card.url && !stamps.paused ? (
            <View style={styles.code}>
              <QrCode value={card.url} size={240} label={t("pay.mini.visitsQr")} />
            </View>
          ) : null}
          <Text role="boxTitle" style={styles.centered} accessibilityLiveRegion="polite">{stamps.full ? t("pay.stamps.full") : t("pay.stamps.count", { filled: stamps.filled, total: stamps.total })}</Text>
          {stamps.paused ? (
            <Text role="body" style={styles.centered}>{t("pay.stamps.paused")}</Text>
          ) : (
            <>
              {stamps.reward ? <Text role="body" style={styles.centered}>{stamps.reward}</Text> : null}
              {card.url ? <Text role="small" tone="muted" style={styles.centered}>{t("pay.mini.showStaff")}</Text> : null}
            </>
          )}
          {notRefreshed(light) || notRefreshed(read) ? <LastUpdated at={Math.max(light.dataUpdatedAt, read.dataUpdatedAt)} /> : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, alignItems: "center", gap: space.md, padding: space.lg },
  code: { padding: space.lg, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  centered: { textAlign: "center" },
});
